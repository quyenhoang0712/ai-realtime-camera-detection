# Softlab Admin V1

Type `/admin` in the Terminal or open `/admin`. The password form submits directly to the same-origin API. Access requires both a successful Supabase Auth password grant and a UUID in `softlab.admin_users`. The dashboard opens at `/admin/overview`. Admin and privacy routes load independently of the room, webcam and inference modules.

## Set up a hosted environment

1. Use a dedicated Supabase project for production. Use another database and Auth tenant for previews and development. In Authentication, enable email/password, disable **Allow new users to sign up**, and leave anonymous sign-ins disabled. Add a confirmed administrator using Authentication → Users. Copy the user's UUID.
2. Enable Supabase Cron (`pg_cron`) under Integrations. Run the complete [migration](../../supabase/migrations/20261203024451_admin_analytics.sql) once as the database owner in SQL Editor. It creates the private schema, indexes, policies, backend role, retention function and, if Cron is enabled, the nightly job. Keep `softlab` out of the Data API's exposed schemas.
3. In a trusted SQL client, grant the app a dedicated database login and allowlist the confirmed administrator. Replace the sample UUID with the real UUID. In psql, `\password` prompts privately. Save the generated database password in the server's secret store.

   ```sql
   create role softlab_app login in role softlab_backend;
   insert into softlab.admin_users(user_id)
   values ('<confirmed Supabase Auth user UUID>');
   update softlab.system_settings set dataset='production' where singleton;
   ```

   ```text
   \password softlab_app
   ```

   Use `dataset='test'` in the isolated testing database. Revoking an administrator with `delete from softlab.admin_users where user_id = '<UUID>'` invalidates their sessions through the foreign key. Changing a password alone leaves existing app sessions valid until expiry. Delete that user's rows in `softlab.admin_sessions` for immediate revocation.

4. In Vercel, use this repository's root as Root Directory. Use Node.js 24.x. The checked-in install and build commands install both dependency sets and produce `web/dist`. The eight files in `api/` are Node Functions. The SPA rewrite excludes API paths. Set the following variables **on the server**, scoped to the intended environment. The example file is at [the repository root](../../.env.example).

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Supabase Connect → transaction pooler URI, using the dedicated login, its URL-encoded password and the project reference in the pooler username. Use the hostname and port supplied by the dashboard. The server uses two connections per instance and disables prepared statements. |
   | `DATABASE_CA_PEM` | Optional PEM root CA from the database connection settings if the default system trust roots do not validate the server certificate. Newlines or literal `\n` are supported. |
   | `SUPABASE_URL` | Project URL, such as `https://<project-ref>.supabase.co`, without a trailing slash. |
   | `SUPABASE_PUBLISHABLE_KEY` | Publishable key for this Auth project. The browser does not need it. |
   | `APP_ORIGIN` | Exact origin including scheme, with no trailing slash. Use `https://softlab404.vercel.app` for its production domain. Each test or preview needs its own matching origin. |
   | `RATE_LIMIT_SECRET` | Independent random secret of at least 32 characters, e.g. generate with `openssl rand -hex 32`. |
   | `ANALYTICS_MODE` | `production` requires Vercel's `VERCEL_ENV=production` and production dataset. `test` requires a nonproduction environment and test dataset. Any other value disables ingestion. |
   | `ANALYTICS_CAMPAIGNS` | Optional comma-separated list of safe public campaign, medium or source slugs. Lowercase letters, digits, hyphens and underscores, up to 40 characters. Never configure personal identifiers or secrets. |
   | `ANALYTICS_REFERRERS` | Optional comma-separated list of public referring domains approved for storage beyond the built-in platforms. |

   Vercel supplies `VERCEL` and `VERCEL_ENV`. Enable system environment variables for the project. Configure separate secrets for preview and production. No service-role key or frontend environment variable is required.

5. Verify the retention job under Integrations → Cron. If Cron was enabled after migration, run the following as the database owner. The schedule runs at 18:15 UTC, or 01:15 in Ho Chi Minh City. Check the job's run history after its first execution. On standalone PostgreSQL an owner-operated daily scheduler can call the same function.

   ```sql
   select cron.schedule('softlab-retention','15 18 * * *','select softlab.maintain()');
   ```

6. Once deployment is authorized, check that anonymous `GET /api/admin/report` returns JSON and HTTP 401, sign in with an allowlisted administrator, and verify a **consented preview visit in its isolated database**. The production dashboard starts with the traffic actually collected there.

Platform references cover [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart), [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) and [Vercel request metadata](https://vercel.com/docs/headers/request-headers).

## Run locally

Use Node 24.x. From the repository root run `npm ci`, then `npm ci --prefix web`. Copy `.env.example` to the ignored root file `.env.local` and use the isolated database and Auth values. Start the API with `npm run dev:api`, then run `npm run dev --prefix web -- --host 127.0.0.1 --port 5173`. Open `http://127.0.0.1:5173/admin`. Vite proxies `/api/` to loopback port 4174. An unconfigured backend returns an error on sign-in and never grants dashboard access.

## API

All paths are relative to the same origin. JSON responses carry private, no-store caching. Writes check the configured Origin. Login, settings and ingestion accept JSON.

| Method and path | Behavior |
| --- | --- |
| GET /api/analytics/config | Returns collection status and approved campaign/domain vocabulary. The tracker requests this after consent. |
| POST /api/analytics/ingest | Accepts one session, one consented visitor, coarse context and 1–24 events. Maximum 16 KiB. Returns 204 on success, duplicates of an existing batch, admin exclusion or disabled collection. Unknown fields, invalid dates, IDs or categories return 400. |
| POST /api/admin/login | Accepts `email` and `password`, maximum 2 KiB. Returns a one-hour opaque session cookie upon successful Auth and allowlist checks. Failure is generic. Shared PostgreSQL limits allow 8 attempts per IP and 12 per normalized account in 10 minutes. |
| GET /api/admin/session | Reports expiry and environment to an authenticated administrator. Missing, expired or revoked sessions return 401. |
| GET /api/admin/report | Returns a named report. `page` accepts overview, live, visitors, sources, geography, devices, rooms, tools, terminal, journey, errors, settings or security. |
| GET /api/admin/export | Downloads an aggregated CSV for overview (daily totals), devices, sources, rooms, tools or errors. Audited. |
| POST /api/admin/settings | Accepts `{"retention":90}`, from 7 to 365 days. Changes take effect at the next maintenance run. Audited. |
| POST /api/admin/logout | Deletes the server session and expires the browser cookie. Audited. |

Report and export parameters accept `period=today|yesterday|7|30|90|custom`. Custom dates use inclusive `from=YYYY-MM-DD&to=YYYY-MM-DD`, up to 366 days. Civil-day boundaries use Asia/Ho_Chi_Minh. Stored instants use PostgreSQL `timestamptz`. Unavailable services return 503. Rate limits return 429.

## Database schema

| Private table | Contents and lifecycle |
| --- | --- |
| analytics_sessions | Random session and visitor UUIDs, server start, latest observed activity, coarse acquisition/device/country fields and current section. Indexed by start, visitor and live activity. |
| analytics_events | UUID primary key, session foreign key, allowed category and optional bounded duration, client occurrence time and authoritative server receipt time. One start per session. |
| application_errors | One category per error event, keyed to its event ID. Raw records cascade on expiry. |
| analytics_daily_rollups | Ho Chi Minh City date, session starts, daily unique visitors, views and errors. Retained for two years. |
| admin_users | Auth user UUID allowlist. Removing the Auth user removes their authorization. |
| admin_sessions | SHA-256 digest of a 256-bit random cookie, administrator foreign key and absolute expiry. |
| admin_audit_logs | Login, denial, logout, settings changes and exports. Stores administrator UUID when known. Kept for one year. |
| system_settings | Data environment marker and configurable raw retention, initially disabled and 90 days. Only the database owner can change the environment marker. |
| request_limits | HMAC bucket keys, counters and expiry. A shared atomic database update enforces limits across functions. Expired buckets are swept nightly. |

Every table has RLS enabled; the schema grants no public access. The backend role can read the allowlist and perform the necessary operations. It cannot add an administrator, change the environment marker or execute maintenance. Supply the restricted login to the application.
