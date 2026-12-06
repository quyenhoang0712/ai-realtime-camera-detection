# Softlab Analytics Documentation

## Overview & Privacy Guarantees

Softlab collects **opt-in, zero-PII visitor analytics** designed to measure real engagement across the terminal, 3D spatial reconstruction, Workspace rooms, interactive studio tools, and technical reliability.

- **Consent-first (`web/src/analytics/privacy.ts`)**: Tracking is disabled by default (`localStorage['softlab.analytics.consent'] !== 'yes'`). Visitors opt in or withdraw consent anytime via `/privacy` (linked from the terminal footer).
- **DNT / GPC honored on both client and server**: Requests with `Sec-GPC: 1` or `DNT: 1` disable `/api/analytics/config` and are discarded (`204`) by `/api/analytics/ingest`.
- **Admin/Dev/Test traffic exclusion**:
  - Any request carrying an admin session cookie (`softlab_admin` / `__Host-softlab_admin`) is excluded from visitor analytics.
  - Routes under `/admin` never initialize the public tracker.
  - Production ingestion requires BOTH `VERCEL_ENV=production`, `ANALYTICS_MODE=production`, AND `softlab.system_settings.dataset = 'production'`. Non-production runtimes can only ingest into isolated `'test'` databases (`ANALYTICS_MODE=test`).
- **No PII or sensitive capture**: Raw IPs, full User-Agent headers, query strings, typed terminal arguments, passwords, camera frames, and hand landmarks are **never** collected or stored.

---

## Visitor & Session Lifecycle (`web/src/analytics/client.ts`)

| Concept | Behavior |
| --- | --- |
| **Visitor ID** | Random UUIDv4 persisted in `localStorage['softlab.analytics.visitor']` only after consent. Protected by `navigator.locks` so simultaneous initial tabs share one visitor ID. Independent browsers generate independent visitor IDs. Cleared on consent withdrawal. |
| **Session ID** | Random UUIDv4 stored per-tab in `sessionStorage['softlab.analytics.session']`. Refreshing within 30 minutes preserves the session; returning after 30+ minutes of inactivity starts a fresh session. Separate tabs count as separate sessions. |
| **Batched Transport** | Events queue in memory (max 96, flushed in batches up to 24 or every 45s heartbeat; `keepalive: true` on `pagehide`). Idempotent `id` (`UUIDv4` PK) prevents duplicate counts on retries. |
| **Heartbeats & Live Activity** | Visible tabs emit `heartbeat` every 45s; hidden tabs stop heartbeats and flush pending events. Live Activity displays sessions with `ended = false` and `last_active >= now() - 120 seconds`. |

---

## Strictly Allowlisted Event Vocabulary (`web/src/analytics/spec.ts`)

Every event name and optional category detail is validated twice (client + `server/validation.mjs`) against registries (`ROOM_REGISTRY`, `TOOL_REGISTRY`, `TOP_LEVEL_COMMANDS`). Unlisted fields or strings are rejected with HTTP `400`.

| Group | Events | Detail Vocabulary |
| --- | --- | --- |
| **Website** | `session_start`, `page_view`, `session_end`, `heartbeat` | None |
| **Terminal** | `terminal_ready`, `terminal_command`, `command_not_found`, `room_selector_open` | `TOP_LEVEL_COMMANDS` for `terminal_command` (no arguments; `/admin` excluded) |
| **Rooms** | `room_enter_requested`, `room_entered`, `room_exited`, `transition_started`, `transition_completed`, `transition_skipped`, `transition_failed` | `ROOM_REGISTRY` IDs (`node_01`, `node_02`); `transition_completed` & `room_exited` include bounded `duration_ms` |
| **Tools** | `tool_opened`, `tool_closed`, `tool_used`, `library_chapter_opened`, `vehicle_viewer_opened` | `TOOL_REGISTRY` IDs (`vision_workspace`, `cv_library`, `dev_terminal`, `vehicle_vision`, `porsche_gallery`, `music_player`, `clock_panel`, `lighting_panel`, `changelog`, `coffee_break`, `hidden_archive`, `jersey_display`), or chapter IDs |
| **Camera** | `camera_permission_granted`, `camera_permission_denied`, `camera_started`, `camera_stopped`, `camera_error`, `effect_selected` | Manual effect IDs (`skeleton`, `heart`, `portal`, `cube`, `tracking`) |
| **Preferences** | `language_changed`, `lighting_changed`, `mobile_dock_used` | Language (`en`/`vi`), lighting control/preset, dock target (`TOOL_REGISTRY` ID or `focus`) |
| **Errors** | `application_error`, `asset_load_failed`, `webgl_error`, `room_load_failed` | Category only (also indexed in `softlab.application_errors`); no stack traces or messages |

---

## Attribution & Environment Classification

- **Referrers**: Client normalizes `document.referrer` hostname before sending. Known platforms (`instagram.com`, `facebook.com`, `fb.com`, `tiktok.com`, `google.com`, `google.com.vn`, `github.com`, plus `ANALYTICS_REFERRERS`) map to platform labels; other external domains collapse to `"Other websites"`; missing/same-origin referrers become `"Direct or unknown"`.
- **Campaigns**: Only query tags matching built-in allowlists or `ANALYTICS_CAMPAIGNS` are stored (`utm_source`, `utm_medium`, `utm_campaign`).
- **Devices & Country**: Request `User-Agent` reduces to coarse `device` (`Desktop`, `Mobile`, `Tablet`, `Unknown`), `os`, `browser`, and `in_app` (`Instagram`, `Facebook`, `TikTok`, `Unknown`). Country uses `x-vercel-ip-country` exclusively when `VERCEL=1`; local environments report `"Unknown"`.

---

## Timezones, Retention & Rollups

- **Storage**: All timestamps are stored in PostgreSQL as UTC `timestamptz`.
- **Civil-day Reporting**: Date range filters (`today`, `yesterday`, `7`, `30`, `90`, `custom`) and daily series align cleanly to `Asia/Ho_Chi_Minh` (`UTC+07:00`).
- **Retention**: Configurable in `/admin/settings` (`7`–`365` days, default `90`). `softlab.maintain()` aggregates finished Ho Chi Minh civil days into `softlab.analytics_daily_rollups` (kept 730 days) before purging expired raw sessions/events. When a prior comparison period falls outside raw retention, the dashboard explicitly marks comparisons as unavailable instead of fabricating zeros.

---

## Admin Reports Reference (13 Views)

1. **Overview (`/admin/overview`)**: 8 KPI cards with prior-period comparison, daily SVG traffic chart (Visitors / Page views / Sessions / Errors), live visitor count, and summary tables.
2. **Live activity (`/admin/live`)**: Sessions active within the last 120 seconds, auto-polled every 30s when visible.
3. **Visitors (`/admin/visitors`)**: Latest 200 consenting anonymous visitors with session counts, room entries, source, device, country, first/last seen.
4. **Traffic sources (`/admin/sources`)**: Platform sources, referring domains, landing paths, and approved UTM campaigns.
5. **Geography (`/admin/geography`)**: Country breakdown.
6. **Devices (`/admin/devices`)**: Device tier, OS, browser, in-app browser, viewport tier, and browser language.
7. **Room analytics (`/admin/rooms`)**: Per-room requests, entries, failures, failure/skip rates, average transition load time, and average room duration.
8. **Tool analytics (`/admin/tools`)**: All 12 registered tools (opens, uses, avg duration), CV Library chapters, camera permission conversion, camera lifecycle, and mobile dock usage.
9. **Terminal analytics (`/admin/terminal`)**: Terminal ready, recognized commands, unknown commands, and room selector opens.
10. **User journey (`/admin/journey`)**: Sequential session funnel (`page_view` → `terminal_ready` → `room_enter_requested` → `room_entered` → `tool_opened` → `tool_used`) across All / Desktop / Mobile, plus transition outcomes.
11. **Error logs (`/admin/errors`)**: Sanitized error categories (`application_error`, `asset_load_failed`, `webgl_error`, `room_load_failed`, `camera_error`).
12. **Settings (`/admin/settings`)**: Raw retention days editor + active collection posture.
13. **Security (`/admin/security`)**: Current admin session expiry, active session count, multi-session revocation (`Revoke other sessions`), and security audit log.

All analytical & audit reports support CSV export with spreadsheet formula-injection neutralization (`'`).
