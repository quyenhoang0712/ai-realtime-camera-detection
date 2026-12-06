# Softlab Admin V1 — Setup Guide

## Architecture & Security Model

- **Public entry**: Type `/admin` inside the Softlab terminal or navigate directly to `/admin`. (`/admin` is omitted from terminal `help` and autocomplete.)
- **Terminal integration**: The guest and administrator modes share the mounted Terminal window, language controls and visual viewport handling. The Terminal lazy-loads the authentication form and dashboard at `/admin`. After the server confirms the session, the window expands and shows `root@softlab:~#`. Direct admin links use the same flow.
- **Root prompt**: `help` lists the allowed commands. Open reports with `overview`, `visitors`, `live`, `sources`, `devices`, `rooms`, `tools` or `logs`. `refresh` reloads the selected report. `clear` clears command feedback. `logout` and `exit` revoke the server session and restore the guest Terminal. Unknown input is discarded.
- **Live events**: Live Activity shows active sessions and up to 50 recorded interactions from the last ten minutes. The feed refreshes every 30 seconds while visible. Heartbeats contribute to presence estimates and are omitted from the event table.
- **Authorization**: Authentication requires BOTH:
  1. Valid email/password sign-in against Supabase Auth (`POST /auth/v1/token?grant_type=password`), AND
  2. Membership in PostgreSQL table `softlab.admin_users(user_id)`.
- **Sessions & Revocation**: On login, the server generates a 256-bit random session token, stores its SHA-256 digest in `softlab.admin_sessions` with a 1-hour expiry, and sets an `HttpOnly; SameSite=Strict` cookie (`__Host-softlab_admin` in HTTPS production, `softlab_admin` on local HTTP). Signing out deletes the server-side session row immediately. Administrators can also revoke other open sessions from `/admin/security`.
- **Database least privilege**: `softlab` schema is revoked from `public`. All 9 tables have Row Level Security (`RLS`) enabled. The application role `softlab_app` inherits `softlab_backend`, which can read/write session & analytics tables and delete `admin_sessions`, but **cannot** insert/modify `admin_users`, change `system_settings.dataset`, or execute `softlab.maintain()`.

---

## Local Development Setup (One-Command Startup)

### Prerequisites
- Node.js `24.x` (`node --version`)
- Docker Desktop running (used for isolated local PostgreSQL `127.0.0.1:54329` and Supabase GoTrue Auth `127.0.0.1:54328`), **or** external Supabase/PostgreSQL credentials configured in `.env.local`.

### 1. Install Dependencies
```bash
npm ci
npm ci --prefix web
```

### 2. Provision Local Stack & Start Everything
```bash
npm run dev
```
This single command (`scripts/dev.mjs`) automatically:
1. Initializes/starts the isolated Docker PostgreSQL (`softlab-pg-local` on `127.0.0.1:54329`) and Supabase GoTrue Auth (`softlab-auth-local` on `127.0.0.1:54328` with public signup disabled), applies `supabase/migrations/20261203024451_admin_analytics.sql` followed by `supabase/migrations/20261203081439_terminal_controls.sql`, sets `system_settings.dataset = 'test'`, creates the restricted `softlab_app` role, and generates gitignored `.env.local` with random local credentials.
2. Starts the local API server (`server/local.mjs`) on `http://127.0.0.1:4174`.
3. Starts the Vite frontend (`web/`) on `http://127.0.0.1:5173/` with `/api/` proxied to port `4174`.

*(Note: If you already configured `.env.local` to point at your own Supabase project or custom local Auth server, `npm run dev` preserves your configuration instead of overriding it.)*

### 3. Provision Your First Administrator Account
Never hardcode credentials or enable public signups. Run:
```bash
npm run admin:provision
```
Enter the administrator email and password (minimum 10 characters; password input is hidden in interactive terminals). The script:
- Creates (or updates) a confirmed user in Supabase Auth via its admin API,
- Inserts the user's UUID into `softlab.admin_users`, and
- Records an `admin_provisioned` entry in `softlab.admin_audit_logs`.

Then open `http://127.0.0.1:5173/admin` (or type `/admin` in the Softlab terminal) and sign in.

---

## Hosted Supabase Setup (Production / Staging)

1. Use separate Supabase projects for **Production** and **Staging/Preview**.
2. In Supabase **Authentication → Providers / Settings**:
   - Enable **Email/Password**.
   - **Disable** *Allow new users to sign up*.
   - Leave **Anonymous sign-ins** disabled.
   - Create confirmed admin users under **Authentication → Users** and note their UUIDs.
3. Under **Integrations → Cron**, enable `pg_cron`.
4. Run `supabase/migrations/20261203024451_admin_analytics.sql` followed by `supabase/migrations/20261203081439_terminal_controls.sql` once as the database owner in **SQL Editor**.
5. Keep `softlab` excluded from Supabase Data API **Exposed schemas**.
6. Create the dedicated app role, allowlist your admin UUID(s), and enable the appropriate dataset mode:
   ```sql
   create role softlab_app login in role softlab_backend;
   \password softlab_app

   insert into softlab.admin_users(user_id)
   values ('<CONFIRMED_SUPABASE_AUTH_USER_UUID>');

   update softlab.system_settings
   set dataset = 'production' -- use 'test' in staging/preview DBs
   where singleton;
   ```
7. Verify the nightly retention job (`18:15 UTC` / `01:15 Asia/Ho_Chi_Minh`):
   ```sql
   select * from cron.job where jobname = 'softlab-retention';
   ```

## Managing Admin Access

- **Revoke an admin immediately**:
  ```sql
  delete from softlab.admin_users where user_id = '<USER_UUID>';
  ```
  (`softlab.admin_sessions` cascades on delete, invalidating active sessions immediately.)
- **Force logout of a specific admin without removing access**:
  ```sql
  delete from softlab.admin_sessions where user_id = '<USER_UUID>';
  ```
- **Self-service session revocation**: Click **Revoke other sessions** under `/admin/security`.

## Terminal management

Enter `/admin` in the guest Terminal and sign in with an allowlisted Supabase Auth account. The availability and feature pages control room access and the three configurable workspace tools. In Settings, maintenance pauses room access while keeping the guest Terminal and administrator sign-in available. The bilingual notice appears in the guest Terminal. Clients read changes on entry, on focus and every 30 seconds while visible.

Vision Library manages the publication state, bilingual title and learning note for each chapter. The assistant page stores private draft instructions. Provider usage, tokens and costs are unavailable until the assistant has a backend integration.

`GET /api/site/config` serves public settings. `GET /api/admin/control` and `POST /api/admin/control` require a live administrator session. Writes also require the configured origin and current revision. Each successful write records the actor and changed setting in the security audit.
