# FBS player images

Fourth Down supports the 138 FBS programs in `pulse-teams-2026.json`. The offline catalog records ESPN athlete IDs, team membership, jersey, position, image availability and a dated source for every roster. It uses the college-football URL convention documented by [SportsDataverse sdvplot-js](https://plot.sportsdataverse.org/guides/marks), without installing a package for string construction. Images come from ESPN's CDN, not SportsDataverse hosting.

## Runtime flow

Team center → cached `/api/player-images/{team}` → shared roster and statistics components → shared `PlayerArtwork`. Only the selected team's small identity list reaches the browser; the national catalog stays on the server. The roster is collapsed initially and displays 12 cards before expansion. Images have fixed dimensions, lazy loading and asynchronous decoding. No national network crawl or paid API is added to page loads.

CFBD statistics IDs must exist in that team's same-season ESPN roster before being treated as ESPN IDs. Display-name variants (for example Gio/Giovanni and Jr. suffixes) do not override a confirmed ID. The nationwide audit confirms this overlap for all current mirror leaders; this is an observed provider-ID relationship rather than a guarantee about future provider schemas. Tennessee's official school IDs use an explicit reviewed ID crosswalk, initially established by exact name plus jersey. Runtime display is keyed by ESPN athlete ID. Name-only matches and recruiting IDs cannot enable portraits. Game boxscores preserve the ESPN athlete ID directly, including when two players share a name. Recruiting/transfer records lacking an ESPN ID remain outside portrait matching.

## Display permissions

`app/data/player-image-permissions.json` is the reviewed allowlist, keyed by ESPN athlete ID. It is intentionally empty at release: no applicable permission for public Fourth Down display of ESPN headshots has been documented. The MIT software license in [sdvplot-js](https://github.com/sportsdataverse/sdvplot-js) does not supply a photo license. [Disney's terms](https://disneytermsofuse.com/english/) cover ESPN-branded products and do not document a free grant for this use. Technical image availability is tracked separately from authorization.

To enable a player, add a reviewed record containing `url`, `permissionUrl` (a public permission document or durable evidence reference), `rightsHolder`, and `reviewedAt`. Optional fields: `expiresAt` and `attribution` (displayed beside the image). A record is evidence of a human rights review, not an automated legal determination. Review the actual permitted site, uses, credits, territory, duration, and delivery method before adding it. If a license requires a clickable credit or other presentation beyond the current plain-text credit, implement that condition before enabling the image. An alternate authorized HTTPS image source can be used under the same ESPN identity. ESPN CDN URLs must refer to the exact athlete ID. Missing, malformed, expired or unreviewed records fail closed. Delete a grant and redeploy to revoke it.

No blanket switch can enable all ESPN headshots. No headshot URL is sent to an image element unless the allowlist contains a valid record. A failed photo falls back to the existing team logo, then initials if the logo also fails. This applies to roster cards, roster profiles, season statistics, and game-statistics profiles.

The remaining blocker is documented permission covering public display of the relevant photographs in Fourth Down, or an alternate authorized image source. A working URL, public roster, code license, or CDN hosting does not supply that evidence. No paid service is required by the implementation.

## Refresh and verification

Run `node --experimental-strip-types scripts/sync-player-images.mjs` from `fourth-down/` to refresh all roster identities, decode image responses in memory and regenerate `reports/player-image-coverage-2026.json`. The process is bounded to six roster requests and twelve image requests concurrently, retries transient errors, and refuses to replace the catalog if a team roster or Tennessee identity crosswalk is incomplete. Photo files are never written to the repository. `available` means the response decoded; it does not assert that the photo is licensed, current, unique or the correct person's likeness. Review source updates before releasing refreshed catalogs.

Run `node --experimental-strip-types scripts/audit-player-matching.mjs` to check current production season-stat identities against the catalog. The report distinguishes missing stats, unmatched IDs, and request failures.

Run the standard type, lint, unit-test and build checks. With an isolated local development server, run `TEST_URL=http://127.0.0.1:3087 TEST_OUTPUT=/absolute/output/path node scripts/player-images-browser-check.mjs`. This test temporarily adds a synthetic permission and a locally intercepted synthetic portrait, verifies the allowed path plus photo → logo → initials, and restores the original allowlist in `finally`. Never deploy while that test is running; verify the allowlist is empty before release. It uses iPhone and iPad WebKit emulation plus desktop Chromium, not physical-device Safari.

The release validation also found an existing category-button contrast failure in desktop Chromium (gold text on its native gray button background, 3.14:1). Explicit theme backgrounds replace those browser defaults, and roster expansion controls retain 44px touch targets.
