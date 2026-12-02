# Notification reliability repair — December 1, 2026

## Findings and limits

The release-time production audit proves that the CFP event was detected and Apple accepted both eligible pushes. One installation reported a resolved display call; the other had no device receipt. A resolved call does not prove a visible banner. Neither VAPID rejection nor the precise cause of the missing receipt is established. Stored encryption keys matched the most recent inspection of the renewed installation. Other subscriptions had CFP muted, and remain muted.

The previous five-minute CFP event expiry and provider queue lifetime were unsuitable for offline phones. This release gives new CFP events a 24-hour useful window and high transport urgency. It does not reset the event identity or replay already accepted historical editions. Push providers may shorten their storage window. iOS notification presentation remains outside server control.

Pulse's classifier demonstrably rejected confirmed coaching stories with surname-only names or two schools. Acting-school resolution now separates the hiring school from the former employer. Surname/full-name reports of the same team, coach and action share an identity. FBS head-coach changes qualify for existing national-news preferences; coordinator changes remain team scoped. Sources, content verification, two-hour news freshness, speculation exclusions, opt-outs and the two-per-six-hour news budget remain enforced. Unrecognized wording still fails closed.

A further live dispatch exposed a readiness migration gap: the f157 installation had a real Pulse display receipt from November 30 but its later readiness flag was absent. The repair recovers readiness only from a recent, server-retained, capability-authenticated real news display receipt. CFP receipts, provider acceptances, tests and unproven installations cannot enable that flag. The migration uses the existing audience scan and runs once, with compare-and-set writes that preserve all subscription choices and identities. App entry also upgrades unsupported worker controls using saved server choices.

## Delivery handling

- Explicit HTTP 429/5xx rejections and pre-send failures can retry on subsequent scheduled checks, at most three attempts per retained event. Provider Retry-After is honored. Retained events survive advancing the feed baseline and re-check current subscriptions and preference gates.
- Unknown network outcomes and accepted pushes are not resent solely because telemetry is missing. An explicit worker storage/display failure can safely release the original claim for at most two redeliveries while the event remains useful; a failed news display refunds only that attempt’s budget reservation. Duplicate suppression is never counted as a confirmed display. Expired and removed endpoints retain existing handling.
- The live renewed iOS installation reported a seen-store failure after successfully reading settings, while a second push displayed. The new worker serializes atomic seen-store writes and reopens storage once after a failed transaction, preserving durable deduplication and local opt-outs. A rejected showNotification call releases its local claim. Successful calls and duplicate pushes stay deduplicated. Missing worker settings can be restored from saved server choices on app entry without submitting local drafts, changing preferences, prompting for permission, or creating subscriptions.
- Receipt capabilities outlive the provider queue. Outcome keys have two-day expiry. Pending receipt monitoring is bounded to 50 entries in the existing last-check record; the first outcome check is after one minute, missing receipts get ten minutes of grace, and unresolved cases are checked hourly. It adds no subscription scans and no new steady-state quiet-dispatch Redis calls; the readiness migration adds one evidence read on its first run. Receipt monitoring requires the scheduled dispatcher to execute.

## Operations

Protected `/api/alerts/verification` exposes classifier counts/rejection reasons, pending provider acceptances, retry work, and receipt gaps separately. `/api/alerts/health` requires the existing scheduler credential and returns 503 for stale scheduler activity, stale/failed classifier refresh, audit/send failure, recorded receipt gaps, or news held for an unready worker. It returns aggregate counts only, without subscription identities. It does not send a diagnostic push.

Receipt gaps emit a private scheduler audit and an error log once, then stay visible in last-check until resolved or the bounded observation window expires. Classifier refresh failures emit an error and release the refresh latch for recovery. There is no new paid service or separate notification channel. An independent outage alert requires an existing external monitor to query the health endpoint; the dispatcher cannot report its own total absence of execution. Do not describe logs or this endpoint as a separately routed on-call notification.

Apple's declarative fallback was reviewed but not enabled: unconditional fallback display can conflict with queued-message local preference suppression. Preserve user preference authority while investigating transport evidence.

## Verification

Automated tests exercise classification positives/negatives, national/team choices, same-story dedupe, provider rejections, retry caps, unsubscribe during retry, Pulse budgets/readiness, worker failure/restart, receipt gaps/clearance, protected health and missing worker settings recovery. Full-suite, build, hosted-preview and production evidence accompanies the release report. No automated result establishes an owner-visible iPhone banner.

References: [Web Push protocol](https://www.rfc-editor.org/rfc/rfc8030.html), [Apple Web Push](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers), [WebKit lifecycle and declarative fallback](https://webkit.org/blog/16535/meet-declarative-web-push/).
