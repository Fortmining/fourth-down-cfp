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
