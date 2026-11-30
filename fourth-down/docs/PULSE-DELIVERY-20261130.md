# Pulse delivery investigation — November 30, 2026

Production baseline: d1f6b7b (PR89). PR85 added news push; PR87 restored Yahoo article photos. Neither release record establishes physical iPhone receipt. Open PR19 is the older private playoff-engine work and is outside this repair. National roster/image work is already active in a separate existing checkout; this repair does not edit those components.

## Historical evidence

The Tennessean / Yahoo report “Tennessee QB Faizon Brandon out for season, CFP with knee injury” was published at 2026-11-30T16:19:17Z and ingested at 16:30:32.920Z. The captured public production packet maps it to Tennessee (2633), with article evidence and no conflicted/retracted state. The production classifier produces one newsAvailability event, expiring at 18:19:17Z. The article postdates PR85, so pre-activation timing does not explain this particular missed alert. ESPN's separate Brandon headline had no team match and was conflicted, but that does not disqualify the eligible Yahoo report.

This demonstrates ingestion, source eligibility, team matching and event derivation, not a provider attempt or iPhone receipt. Global /api/alerts/config timestamps cannot identify which category or device displayed a notification. Production admin diagnostics require the existing private dispatch credential, which this chat does not have; do not expose credentials or broaden access to obtain it.

## Release

Existing opted-in apps check for notification-worker updates on any AppFrame entry and when resuming, with a 15-minute throttle and concurrent-call coalescing. No permission prompts, subscriptions, preference writes, game rules or production keys are changed by this check. A unique worker build identifies this release.

The existing dispatch last-check record now includes bounded news candidate/send/failure/defer/filter/rate-limit/duplicate counts without a new recurring job or Redis write. Existing time and news budgets remain in force. This exposes silent deferrals rather than claiming that a time-budget change alone fixes delivery.

Authenticated device inspection returns only that device's recent Pulse evidence and the compact scheduler summary. It excludes endpoints, keys, capabilities and other devices.

“Test Pulse injury alert” queues one clearly labeled probe for the existing scheduled invocation, using the saved first favorite and injury category. The worker applies normal news selection; the generic test bypass is not used. Changing the category, removing the favorite or unsubscribing suppresses the queued probe. Test IDs, claims and display evidence are separate from real news; a probe never populates real news verified-types. No real historical story is resent.

## Acceptance gate

Physical iPhone receipt remains UNCONFIRMED. In the installed Production app: Settings → Notifications → Device & delivery → Test Pulse injury alert, then lock the phone. Confirm seeing the labeled alert; tap it to reopen Settings. Inspect this device can distinguish provider acceptance, worker selection and display acknowledgement. A browser acknowledgement is still not proof that the user saw the OS banner.

After the device gate, continue the coordinated job with the existing national roster/image result, SportsDataverse data reuse, the sports-app visual system and Game Center improvements. Do not merge the old private model PR merely to satisfy this repair.


## Physical test result and follow-up

The user reported no iPhone alert after five minutes. Device 6bd270393c2f returned “Latest Pulse: provider-accepted at 2026-11-30T18:20:00.770Z.” This is a failed user-visible acceptance test, not a fix confirmation. The latest-record summary cannot establish that an earlier received/displayed record is absent.

Read-only inspection now asks the active worker for its actual revision, stored-settings presence and injury selection, checks the browser subscription against its capability, and lists all retained stages for Pulse events. The server logs only a compact sanitized inspection summary under the existing Vercel project so the operator can read the result without a dispatch secret or exposing subscription credentials. No additional push, opt-in, preference change, subscription replacement or worker database migration is performed by inspection.

## Current blocker confirmed; transport renewal

The user confirmed that Saturday game alerts arrived. The same installed app now reports “Notification permission: Allowed” and “Saved subscription needs renewal.” Its active worker answers pulse-evidence-20261130 and selects injury alerts, but PushManager has no active subscription. Permission alone is not a working subscription. The server retained its previous APNs record and accepted the test at 18:20Z; no worker acknowledgement for that test was retained. The historical Brandon event also appears under its expected derived ID in the actual device's duplicate-suppression records. This establishes the current test failure's missing-device-subscription blocker, not the exact instant the subscription disappeared or every earlier delivery outcome.

“Renew this device & test Pulse” runs only on an explicit gesture in the installed app. It creates the missing browser transport, then atomically replaces only the capability-authorized server record. Favorites, follows, notification choices, activation/access timestamps, prior duplicate claims, rate budgets and inbox scope are retained. Another existing device cannot be overwritten. The old server record is removed only after the replacement is committed. No existing browser subscription is unsubscribed as part of renewal.

A pending renewal retains known replacement controls locally before the server request. If the response is lost after commit, a later attempt verifies those controls and completes the same renewal; it does not create another subscription or silently discard the new transport. After the worker acknowledges the preserved preferences, the same gesture queues one clearly labeled Pulse-category test through the existing four-minute scheduler. A provider acceptance or worker display acknowledgement still does not replace the user's confirmation of seeing the notification.

New news types now wait for an authenticated protocol-version acknowledgement from a capable worker. Current apps perform this read-only handshake on entry/resume; successful preference writes also acknowledge it. An older worker that cannot interpret news must not be sent new news types while game alerts remain available. The guard adds no recurring Redis read to dispatch and does not reset choices or game access. This also addresses the documented WebKit requirement to display a visible notification for standard Web Push: https://webkit.org/blog/12945/meet-web-push/ .
# Renewed-device delivery evidence

Production `43eb0038e38057f09cc411e25f066ca3157950ae` renewed the affected iPhone connection at 19:10:43 UTC without changing saved choices. The user confirmed renewal, but initially saw no alert. Inspection then confirmed current subscription, encryption keys and expected worker all matched, with injury selection enabled and permission granted. The renewed connection had no retained Pulse events at that point.

The user explicitly queued one additional Pulse injury delivery test. For that same test event, production recorded provider acceptance at 19:20:03.276 UTC (201), iOS worker receipt at 19:20:04.319 UTC, and notification display acknowledgment at 19:20:04.431 UTC. Worker `pulse-renewal-20261130`, zero open clients. These are real physical-device receipts, not browser mocks or endpoint-health assertions. The user then explicitly confirmed: “Received injury test notfication.” Physical iPhone receipt is verified for this test on the renewed connection. This does not retroactively prove the original Faizon alert was seen or establish that every future article will qualify.

At 19:28 UTC, a production feed check returned live ESPN, FOX and Yahoo source captures with stories published at 19:18–19:23 UTC. The archive warning affects persistent story retention; the existing bounded source fallback continued fresh ingestion. No quota counters or budgets were reset, and the warning is not presented as a push-provider failure.
