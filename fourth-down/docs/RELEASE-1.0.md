# Fourth Down 1.0

## Pulse reliability

The December 3, 2026 Tennessee Athletics announcement, “Heupel Named George
Munger Coach of the Year Semifinalist, USA Today All-SEC Teams Announced,” is
the ingestion-to-delivery regression case. Its text confirms the USA Today
Sports Network SEC Coach of the Year honor, alongside Munger semifinalist and
All-SEC team announcements.

Verified production causes:

- Official university football news was not in the live source registry. The
  classifier's fixed publisher list also excluded university sources.
- Coaching/player awards and All-Conference selections had no confirmed-event
  classification rules. Generic coaching-hire rules did not cover these honors.
- The general two-hour news window was unsuitable for an award article discovered
  later that day or the following day. Confirmed honors now have a bounded
  48-hour eligibility window; ordinary breaking-news timing stays unchanged.
- Source refresh previously happened after the dispatch response. A new event
  therefore waited for another scheduler cycle. Fresh classifications are now
  awaited before delivery, with the existing cached fallback on failure.
- Two subscriptions lacked the news-ready marker despite authenticated evidence
  from shipped news-capable workers. Bounded recovery uses actual device
  receipts/reports, preserves saved choices, and leaves unknown workers gated.
- The universities' legacy RSS addresses redirect or return empty bodies. The
  production adapter intentionally rejects redirects. Verified canonical
  `/api/v2/rss/xml?path=football` addresses are used directly.

The scheduler itself was healthy. Existing subscription choices, capabilities,
VAPID keys, server-side claims, safe-retry policy, inbox identity and news budgets
remain intact. Confirmation checks keep rumors and projections out of factual
award notifications. Major team announcements and Heisman finalists/winners use
the existing team-news/national-news preferences.

Seven official university football feeds supplement the existing providers:
Tennessee, Alabama, Georgia, Texas, Ohio State, Michigan and Oregon. The Heisman
Trophy Trust's own feed covers official award announcements. These are bounded
headline/date/source-link integrations, without article crawling, copied bodies
or university feed photos. The existing 138-team directory remains unchanged;
these seven feeds are not a claim of official-source coverage for every school.

Public Pulse delivery status now shows the last successful scheduled news check,
source health and latest browser display receipt across subscribed devices.
Protected operations health additionally reports classification rejections,
per-source observations, pending worker readiness and delivery counts.

### Production delivery proof

The actual Heupel article generated event
`pulse-news:1eeccc01ab65e23fbff49826`. On December 4 at 21:36 UTC (4:36 PM EST),
production provider acceptance was followed by browser `displayed` receipts on
two iOS subscriptions and one macOS subscription, with zero open app clients.
A repeat dispatch suppressed the same event rather than sending it again.
All five stored subscriptions' preferences compared equal before and after.
Private device identifiers and credentials are intentionally excluded here.
A browser display receipt confirms the notification API completed; it does not
prove a person saw an OS banner.

## Power Rankings

`/power-rankings` and the Power Rankings choice in `/rankings` cover all 138 FBS
programs. Overall, offensive and defensive ranks, national/conference filters,
records, weekly movement and expandable explanations use the existing design.

Game-level EPA jointly estimates offensive contribution and defensive prevention
with opponent adjustment and shrinkage. A second regression learns contributions
from adjusted efficiency, opponent strength, quality wins, annual roster talent
and recent performance. Missing talent uses a disclosed median prior. Overall
records include FCS games; fitting and validation use FBS-versus-FBS games.

2024 fits the model; 2025 selects regularization; 2026 is the untouched forward
holdout. Every target-week example uses only earlier games and plays. On 539
held-out games, margin MAE was 12.70 points versus 13.003 for win-rate and 13.318
for raw-EPA controls. Winner accuracy was 65.49%, below the win-rate baseline's
66.79%. This supports strength/margin context, not a claim of superior winner
prediction. Bracket Lab therefore exposes these ranks as optional context while
retaining its existing probability engine.

`POWER-RANKINGS-BACKTEST.json` contains coefficients, tuning trials and baseline
comparisons. Weekly history is reconstructed from revised source data, not a
contemporaneously archived forecast. Annual talent is assumed to be a preseason
input; historical-vintage uncertainty remains a limitation.

## Heisman Race

`/heisman` provides ten independent contenders, athlete-ID headshots, team logos,
position-specific statistics, last-three-game performances, weekly movement and
current ESPN upcoming matchups. Historical weekly selections remain separate
from the live schedule overlay. Missing photos use initials rather than another
player's image.

Linear and Gaussian-kernel ridge candidates are fitted on 2024 official voting,
with model family, shrinkage and positive-example weight selected on 2025 ranking
quality. The selected model recovered five of the official 2025 top ten.
2026 uses a refit on both historical seasons. This is explicitly experimental:
two voting seasons do not support calibrated win probabilities or a claim that
voter narratives, injuries and rare defensive/two-way contenders are captured.
Scores are model indices, never official votes or win probabilities. Official
announcements and independent projections have separate labels.

## Sources and refresh

- EPA: https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/cfbfastR_cfb_pbp
- Scores and schedules: https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_schedules
- Roster talent: https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/cfb_team_talent
- Player boxes: https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_cfb_player_box
- Live upcoming matchups: the existing ESPN team-schedule adapter, hourly cached.
- Official voting: Heisman Trophy Trust 2024 and 2025 press packets, linked in the app.
- Heupel article: https://utsports.com/news/2026/12/3/football-heupel-named-george-munger-coach-of-the-year-semifinalist-usa-today-all-sec-teams-announced

The existing private host publishes bounded analysis JSON through the existing
Cloudflare-protected origin. Resource `/v1/teams/0` represents the national
aggregate inside the existing summary API; individual team resources and
authentication remain unchanged. No tunnel or access-policy expansion is needed. A dedicated Monday/Thursday 12:30 UTC timer uses
conditional public dataset downloads and no CFBD credits, Redis storage, API key
or additional paid service. Historical files are reused. Both model builds must
succeed before publication; regular files replace previous views atomically.
The app validates identity, coverage, model and timestamps, retains bundled
fallbacks, and exposes its refresh state. No subscription store is used by the
analysis refresh. The existing team-view endpoint is preserved.

## Verification

- Production Heupel receipts on two iOS subscriptions and one Mac; duplicate suppression checked.
- All five saved preference objects unchanged.
- 748 application tests pass, including updated dispatch timing/source-limit expectations.
- Seven private-origin tests pass, including authentication-preserving existing routes,
  fixed insight paths, file bounds and symlink rejection.
- Type checking and production build pass.
- Browser checks cover 390px iPhone, 834px iPad and 1440px desktop: all 138 teams,
  sorting/filtering, ranking-source selection, ten contenders, historical selection,
  no horizontal page overflow and no browser exceptions.
