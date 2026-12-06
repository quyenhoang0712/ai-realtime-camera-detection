# Softlab Admin V1 — Architecture, Setup & API

Type `/admin` in the Softlab terminal or open `/admin` directly (`/admin` is omitted from guest `help` and autocomplete). The password form submits directly to the same-origin API. Admin and privacy routes load independently of the 3D room, webcam, and inference modules.

---

## Architecture & Security Model

- **Terminal integration**: Guest and administrator modes share the mounted Terminal window, language controls, and visual viewport handling. Entering `/admin` lazy-loads authentication and the dashboard; once verified, the window expands to `root@softlab:~#`.
- **Root prompt**: Allowed commands (`web/src/admin/commands.ts`) are `help`, `overview`, `visitors`, `live`, `sources`, `devices`, `rooms`, `tools`, `logs`, `availability`, `assistant`, `library`, `features`, `security`, `settings`, `refresh`, `clear`, `logout`, and `exit`. Unknown input is discarded.
- **Authorization**: Access requires BOTH:
  1. A valid email/password sign-in against Supabase Auth (`POST /auth/v1/token?grant_type=password`), AND
  2. Membership in PostgreSQL table `softlab.admin_users(user_id)`.
- **Sessions & revocation**: On sign-in, the server generates a 256-bit random session token, stores its SHA-256 digest in `softlab.admin_sessions` with a 1-hour expiry, and sets an `HttpOnly; SameSite=Strict` cookie (`__Host-softlab_admin` in HTTPS production, `softlab_admin` on local HTTP). Signing out deletes the session row immediately. Administrators can also revoke other open sessions from `/admin/security`.
- **Live activity**: Shows active sessions (`ended = false`, `last_active >= now() - 120 seconds`) and up to 50 newest non-heartbeat events from the last 10 minutes, polling every 30 seconds while visible.
- **Database least privilege**: Schema `softlab` is revoked from `public` and all 9 tables enforce Row Level Security (`RLS`). The runtime role `softlab_app` inherits `softlab_backend`, which can read the allowlist, read/write session and analytics tables, delete `admin_sessions`, and update `system_settings(retention_days, controls, controls_revision)`. It **cannot** insert/modify `admin_users`, change `system_settings.dataset`, or execute `softlab.maintain()`.

---

## Local Development Setup

### Prerequisites
- Node.js `24.x` (`node --version`)
- Docker Desktop running (isolated local PostgreSQL `127.0.0.1:54329` + Supabase GoTrue Auth `127.0.0.1:54328`), **or** external PostgreSQL and Supabase Auth credentials configured in `.env.local`.

### 1. Install Dependencies
```bash
npm ci
npm ci --prefix web
```

### 2. Provision Local Stack & Start Dev Servers
Recommended one-command startup from repository root:
```bash
npm run dev
```
This (`scripts/dev.mjs`) automatically:
1. Starts/initializes local PostgreSQL (`softlab-pg-local` on `127.0.0.1:54329`) and GoTrue Auth (`softlab-auth-local` on `127.0.0.1:54328`, public signup disabled), applies `supabase/migrations/20261203024451_admin_analytics.sql` followed by `supabase/migrations/20261203081439_terminal_controls.sql`, sets `system_settings.dataset = 'test'`, creates the restricted `softlab_app` role, and writes gitignored `.env.local` if absent (existing user-configured `.env.local` external URLs are preserved).
2. Starts the local API server (`server/local.mjs`) on `http://127.0.0.1:4174`.
3. Starts Vite (`web/`) on `http://127.0.0.1:5173/` with `/api/` proxied to port `4174`.

To run the API and frontend separately against an already configured `.env.local`:
```bash
npm run dev:api
npm run dev --prefix web -- --host 127.0.0.1 --port 5173
```

### 3. Provision an Administrator Account
Never hardcode credentials or enable public signups. Run:
```bash
npm run admin:provision
```
Provide an email and password (minimum 10 characters; hidden input in interactive terminals). The script creates or updates a confirmed user in Supabase Auth, inserts the user UUID into `softlab.admin_users`, and logs `admin_provisioned` in `softlab.admin_audit_logs`. Open `http://127.0.0.1:5173/admin` or run `/admin` in the terminal to sign in.

---

## Set up a Hosted Environment (Production / Staging)

See also the [Production Deployment Guide](../deployment/DEPLOYMENT_GUIDE.md) and [environment variable template](../../.env.example).

1. Use separate Supabase projects for **Production** and **Staging/Preview**. In **Authentication → Providers / Settings**, enable **Email/Password**, disable **Allow new users to sign up**, and keep **Anonymous sign-ins** disabled. Create confirmed administrator user(s) under **Authentication → Users** and copy their UUIDs.
2. Under **Integrations → Cron**, enable `pg_cron`. Run both migrations in order once as the database owner in **SQL Editor**:
   1. [`supabase/migrations/20261203024451_admin_analytics.sql`](../../supabase/migrations/20261203024451_admin_analytics.sql) — creates private schema `softlab`, 9 RLS-protected tables, indexes, `softlab_backend`, `softlab.maintain()`, and nightly cron schedule.
   2. [`supabase/migrations/20261203081439_terminal_controls.sql`](../../supabase/migrations/20261203081439_terminal_controls.sql) — adds `controls` JSONB + optimistic concurrency `controls_revision` to `softlab.system_settings`.
   Keep `softlab` excluded from Supabase Data API **Exposed schemas**.
3. Create the restricted database login, allowlist your admin UUID(s), and configure dataset mode (`'production'` in prod, `'test'` in staging/preview):
   ```sql
   create role softlab_app login in role softlab_backend;
   \password softlab_app

   insert into softlab.admin_users(user_id)
   values ('<confirmed Supabase Auth user UUID>');

   update softlab.system_settings
   set dataset = 'production' -- use 'test' in staging/preview DBs
   where singleton;
   ```
4. In Vercel (`vercel.json`), use repository root as **Root Directory** and Node.js `24.x`. The checked-in build installs root + `web/` dependencies and builds `web/dist`; the 10 files under `api/` (`api/admin/*`, `api/analytics/*`, `api/site/*`) run as Node Functions while SPA rewrites exclude `/api/*`. Set these server-side environment variables scoped to each environment (no `VITE_` secret or service-role key required):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Supabase transaction pooler URI using `softlab_app` and its URL-encoded password (`ssl` + transaction pooler compatible; 2 connections/instance, prepared statements disabled). |
   | `DATABASE_CA_PEM` | Optional PEM root CA if custom TLS validation is needed (`\n` supported). |
   | `SUPABASE_URL` | Project URL (`https://<project-ref>.supabase.co`, no trailing slash). |
   | `SUPABASE_PUBLISHABLE_KEY` | Publishable/anon key for this Auth project (server-side only). |
   | `APP_ORIGIN` | Exact origin without trailing slash (e.g., `https://softlab404.vercel.app`). Required for `POST` origin checks. |
   | `RATE_LIMIT_SECRET` | Random secret >= 32 characters (`openssl rand -hex 32`). |
   | `ANALYTICS_MODE` | `production` requires `VERCEL_ENV=production` and `dataset = 'production'`; `test` requires non-production and `dataset = 'test'`. Any other value disables ingestion. |
   | `ANALYTICS_CAMPAIGNS` | Optional comma-separated allowlist of public UTM slugs (`^[a-z0-9_-]{1,40}$`). |
   | `ANALYTICS_REFERRERS` | Optional comma-separated list of additional public referring domains beyond built-in platforms. |

   Enable Vercel **System Environment Variables** (`VERCEL` and `VERCEL_ENV`).
5. Verify the nightly retention schedule (`18:15 UTC` / `01:15 Asia/Ho_Chi_Minh`):
   ```sql
   select * from cron.job where jobname = 'softlab-retention';
   ```
   If `pg_cron` was enabled after running migrations, schedule it explicitly:
   ```sql
   select cron.schedule('softlab-retention','15 18 * * *','select softlab.maintain()');
   ```
6. After deployment, verify anonymous `GET /api/admin/report` returns HTTP `401` JSON, sign in via `/admin`, and test a **consented preview visit in an isolated test database**.

Platform references: [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart), [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite), and [Vercel request metadata](https://vercel.com/docs/headers/request-headers).

---

## Managing Admin Access

- **Revoke an admin immediately** (`softlab.admin_sessions` cascades on delete):
  ```sql
  delete from softlab.admin_users where user_id = '<USER_UUID>';
  ```
- **Force logout without removing admin membership** (changing a Supabase Auth password alone does not invalidate existing app cookies):
  ```sql
  delete from softlab.admin_sessions where user_id = '<USER_UUID>';
  ```
- **Self-service session revocation**: Click **Revoke other sessions** in `/admin/security`.

---

## Terminal Management & Live Controls

Signed-in administrators can update live site configuration via `/admin/*`:
- **Availability (`/admin/availability`)**: Controls implemented room access (`node_01`). Unimplemented rooms (`node_02`) stay read-only and are rejected server-side (`400`) if targeted.
- **Features (`/admin/features`)**: Enables/disables each registered tool in `TOOL_REGISTRY` (`12` tools synchronized across Terminal, Room Hotspots, MonitorOS, and Mobile Dock).
- **Settings (`/admin/settings`)**: Configures raw analytics retention (`7`–`365` days), maintenance mode (pauses room entry while keeping guest Terminal and `/admin` available), and bilingual terminal notices.
- **Library (`/admin/library`)**: Controls publication status, bilingual titles, and learning notes for CV Library chapters (`chapter-<id>`). Unpublished chapter text is stripped from public payloads.
- **Assistant (`/admin/assistant`)**: Stores private bilingual draft instructions (`assistant`), excluded from `/api/site/config`. Provider usage, tokens, and costs remain unavailable until a backend LLM integration exists.

Public clients poll `/api/site/config` on entry, window focus, visibility change, and every 30 seconds. Every write to `POST /api/admin/control` requires a live admin session, matching `APP_ORIGIN`, and current `controls_revision` (`409` on stale concurrent write), recording `update_<key>` in `softlab.admin_audit_logs`.

---

## API Reference

All paths are same-origin. JSON responses carry `Cache-Control: private, no-store`. State-changing requests verify `Origin === APP_ORIGIN`. Unavailable backends return `503`; rate limits return `429`.

| Method & Path | Behavior |
| --- | --- |
| `GET /api/analytics/config` | Returns collection state and approved campaign/referrer vocabulary after consent check (honors `DNT: 1` / `Sec-GPC: 1`). |
| `POST /api/analytics/ingest` | Accepts `consent`, `session`, `visitor`, coarse `context`, and `1`–`24` events (max `16 KiB`). Returns `204` on success, duplicate event IDs, admin exclusion, or disabled collection; `400` on invalid payload. |
| `GET /api/site/config` | Public read-only configuration returning `{ revision, controls }` (switches, notice, published chapters; hides unpublished chapter bodies and private `assistant` draft). |
| `POST /api/admin/login` | Accepts `email` and `password` (max `2 KiB`). Sets a 1-hour opaque cookie after Supabase Auth + `softlab.admin_users` verification. Rate-limited (`8` attempts/10 min per IP, `12`/10 min per normalized email). |
| `GET /api/admin/session` | Returns expiry and environment metadata for the active session, or `401`. |
| `GET /api/admin/report` | Returns report data (`overview`, `live`, `visitors`, `sources`, `geography`, `devices`, `rooms`, `tools`, `terminal`, `journey`, `errors`, `settings`, `security`). Supports `period=today\|yesterday\|7\|30\|90\|custom` with inclusive `from`/`to` (`<= 366` days) in `Asia/Ho_Chi_Minh`. |
| `GET /api/admin/export` | Downloads formula-safe CSV for `overview`, `devices`, `sources`, `rooms`, `tools`, or `errors`. Audited (`export_<report>`). |
| `POST /api/admin/settings` | Updates `retention_days` (`7`–`365`) or revokes other open admin sessions. Audited. |
| `GET /api/admin/control` | Returns full control document (`revision`, `controls`, metadata) to an authenticated administrator. |
| `POST /api/admin/control` | Atomically patches a single control key with optimistic locking (`revision`) and logs `update_<key>`. |
| `POST /api/admin/logout` | Deletes current session row and clears cookie. Audited. |

---

## Database Schema (`softlab`)

| Table | Contents & Lifecycle |
| --- | --- |
| `analytics_sessions` | Random session & visitor UUIDs, start/last-active `timestamptz`, `ended` flag, coarse attribution/device/country/viewport/language fields. |
| `analytics_events` | UUID PK, session FK (`on delete cascade`), allowlisted category `name`, bounded `detail` & `duration_ms`, client `occurred_at`, server `received_at`. Unique `session_start` per session. |
| `application_errors` | Error category indexed per `event_id`; cascades on raw purge. |
| `analytics_daily_rollups` | Civil-day totals (`Asia/Ho_Chi_Minh`) for sessions, unique daily visitors, `page_view`s, and errors; retained for 730 days. |
| `admin_users` | Allowlisted Supabase Auth `user_id` FK (`on delete cascade`). |
| `admin_sessions` | SHA-256 cookie digest, `user_id` FK (`on delete cascade`), `expires_at`. |
| `admin_audit_logs` | Login, denial, logout, provisioning, settings/control updates, revocations, and CSV exports; retained for 1 year. |
| `system_settings` | Singleton (`dataset`, `retention_days`, `controls`, `controls_revision`). |
| `request_limits` | PostgreSQL-backed HMAC counters with expiration for ingestion and login throttling. |

Related documents: [Analytics & Event Definitions](analytics.md) · [Verification Report](verification.md) · [Production Deployment Guide](../deployment/DEPLOYMENT_GUIDE.md)
