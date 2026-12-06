# Analytics definitions and event contract

Collection is opt-in everywhere. The public Terminal links to `/privacy`. The visitor can withdraw consent there. Do Not Track and Global Privacy Control override stored consent. The persistent random visitor ID is local to the consenting browser profile. Distinct tabs start independent sessions, refresh within 30 minutes preserves the session, and a return after inactivity starts another session. Independent browser profiles count separately. Browser IDs estimate people and clearing storage changes that estimate.

Each packet contains `consent`, `session`, `visitor`, `context` and `events`. Each event has a random `id`, allowlisted `name`, occurrence time `at` in epoch milliseconds, and only the optional category or duration specified below. The server assigns the authoritative receipt time, rejects occurrence times outside a 30-minute window and bounds durations to one day. Retried event IDs do not increase counts.

| Events | Recorded information |
| --- | --- |
| session_start, page_view, session_end, heartbeat | Visibility and navigation lifecycle. Visible tabs send a heartbeat every 45 seconds. Hidden tabs stop the interval and flush pending activity. |
| terminal_ready, room_selector_open, command_not_found | Milestones and unknown-command counts, without typed text. |
| terminal_command | Recognized public command name from the existing command list. Arguments and the hidden administrator command are excluded. |
| room_enter_requested, room_entered, room_exited | Registry room ID. Observed exits include elapsed milliseconds where available. |
| transition_started, transition_completed, transition_skipped, transition_failed | Registry room ID. Completion includes elapsed loading and reconstruction time. |
| tool_opened, tool_closed, tool_used | TOOL_REGISTRY ID. Opens and closes follow the active workspace. Close includes observed elapsed time. A use is an explicit control activation in the tool. |
| library_chapter_opened, vehicle_viewer_opened | Predefined chapter ID or the vehicle viewer's registry ID. |
| camera_permission_granted, camera_permission_denied, camera_started, camera_stopped, camera_error | Discrete camera lifecycle outcomes. A successful acquisition counts as a grant, including when the browser remembers permission. |
| effect_selected | A manually toggled tracking/effect setting, never the effect inferred from a gesture. |
| language_changed, lighting_changed, mobile_dock_used | Language, selected lighting preset or switch category, or dock workspace/focus target. |
| application_error, asset_load_failed, webgl_error, room_load_failed | Fixed error category only. No exception message, stack, asset URL or recognition data. |

The tracker sanitizes referrers and campaign values **before transmission**, uses a no-referrer fetch policy, and sends a coarse landing category. Known social/search hosts collapse to platform domains. Other unapproved domains become “Other websites”. Missing evidence is “Direct or unknown”. Approved UTM source takes precedence over referrer attribution. The API revalidates the payload, reduces the request User-Agent to categories and accepts country metadata only in the Vercel runtime. Missing metadata displays as Unknown. The application stores no raw IP, User-Agent, query string, password, camera data or unrestricted text in analytics tables. Hosting and identity-provider infrastructure have their own operational logs.

## Reading the reports

- **Overview** counts unique consenting browser IDs and session starts in the selected cohort. Page views count events by occurrence date. Average duration measures start through the last observed activity, capped at the selected period end. New/returning is estimated from the earliest retained session per visitor. Workspace entry and error rates count affected cohort sessions once. The comparison uses the preceding equal-length date range. Deltas for rates are percentage points. Prior-period deltas are unavailable beyond raw retention.
- **Live activity** includes sessions observed within 120 seconds that have no subsequent session end. The feed polls every 30 seconds while visible. The overview counts distinct active browser IDs. Abrupt exits can remain visible until the activity window expires.
- **Visitors** shows the most recently active 200 visitors in the cohort with shortened anonymous IDs. **Sources**, **Geography** and **Devices** group session starts in the period. Campaigns group approved source, medium and campaign together. No GPS permission is requested.
- **Room analytics** counts requested entries, successes, failures and skips. Rates use requested entries. Average load time uses completed transitions; time in a room uses observed exits. Personal Room follows the registry's offline status. **Tool analytics** counts opens and actual control activations. Duration uses observed closes. A browser crash or lost final beacon can omit a duration.
- **User journey** counts sessions that reached each stage in sequence during the period. Each session contributes once per stage. Conversion uses the first stage as denominator; drop-off uses the preceding stage. Desktop and mobile breakdowns are computed independently. Tablet is included in the overall total.
- **Error logs** groups application, room, asset, WebGL and camera errors into categories. **Security** shows recent audit actions. CSV exports use aggregate tables, preserve the selected date range, escape quotes and protect spreadsheet formula cells.
- **Historical data** beyond raw retention is available in daily traffic rollups. Distinct visitors across an arbitrary historical span cannot be reconstructed by summing daily distinct counts. Detailed reports and new/returning estimates reflect retained records. Visible sessions can experience lost final events during abrupt shutdown or extended service outages. A session with an open tab estimates elapsed presence rather than continuous attention.

The browser keeps at most 96 events in memory, batches up to 24, uses keepalive requests on departure, and never writes a tracking queue to disk. Analytics work runs outside animation and inference loops. The client collects no data before consent and stops collection after withdrawal. The public endpoint is designed for anonymous submissions and cannot establish that a consenting client is human.

When a first-time visitor opens Privacy from the Terminal, Return to Softlab takes them back to the original landing page. Collection can then begin with the original campaign URL and browser referrer. Only approved categories enter the payload.
