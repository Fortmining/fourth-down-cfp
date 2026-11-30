# National data and sports experience — November 30, 2026

This release adds national team statistics, an all-FBS player search, ESPN play-level win probabilities and a shared mobile/tablet presentation. It builds on PR90's existing national roster and image-ID integration; it does not duplicate that work or change notification subscriptions, game-alert rules or schedulers.

## Sources and coverage

- SportsDataverse/cfbfastR 2026 play-by-play: 876 completed FBS games, 138 programs, 113,409 included rushing/dropback plays. Nine duplicate/conflicting eligible rows excluded. Archive SHA-256 is preserved in the generated JSON. Games extend through November 28, 21:15 UTC.
- ESPN FPI: 138 programs, publisher update November 30, 09:00 UTC. Clearly labeled a projection, separate from official rankings.
- Existing ESPN athlete IDs: 15,824 roster entries across 138 FBS programs. Search returns at most 40 results per page without transferring the entire catalog to the browser. Authorized-image lookup and existing team-mark/initial fallbacks remain in use.
- Existing ESPN/Fox/Yahoo news adapters remain active under their existing configuration. No duplicate polling or additional news service was introduced.
- ESPN summary win-probability values are joined to actual normalized play IDs and explicit home/away identities. Invalid fractions and absent plays are withheld. Replay shows the supplied estimate and change in percentage points (WPA); it does not generate a CFP forecast.

The main references are https://www.sportsdataverse.org/cheatsheets , https://cfbfastr.sportsdataverse.org/reference/index.html and https://js.sportsdataverse.org/docs/guides/cfb . The app remains TypeScript. The optional offline snapshot builder uses Python/DuckDB; no R runtime or new app dependency is required.

## Snapshot and methodology

`scripts/build-sports-analytics.py` reduces a locally downloaded Parquet archive plus a captured FPI response into `app/data/sports-analytics-2026.json` (about 175 KiB). It does not download a season archive during a request. This is a dated release snapshot, not an unattended live EPA/FPI updater. Source dates and concise methodology are accessible from the table disclosure.

EPA/play includes rushes and dropbacks, including sacks, excludes no-play penalties, and uses the archive's model values. Success means EPA above zero. Rates are unadjusted for opponent strength and include FCS opponents. National ranks are calculated before search/conference filtering. Game-level efficiency is shown only when season, game and both team IDs exactly match the archive.

## Presentation

The common sports layer tightens spacing, uses condensed headline typography, larger team marks, ruled lists and responsive tables. Navigation exposes Teams, Players and Stats; mobile keeps its existing primary navigation and adds destinations to More. Recruiting and Portal retain their existing evidence-backed population and clearly handle missing data rather than inventing recruits or transfers.

## Limits

No additional paid feed, database, recurring job or service was added. The archive does not establish third-party photo rights; the existing authorization lookup determines whether a photo is displayed. Free source availability can change. Play-level live EPA is not fabricated from descriptions. CFP benchmark results and any limitations remain separate from official committee rankings and from game win probabilities.
