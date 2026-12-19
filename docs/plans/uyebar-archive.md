# Plan: UYEBAR archive migration

## Goal

Turn the UYEBAR VK community into one Archive card per confirmed release, readable in the
admin and in the public reader. Posts and playlists are merged; the author's post text wins
where both exist. Every release gets a deadwax lookup, stored References, and the front
cover with the largest real resolution. The card date comes from the latest linked post,
else from the latest VK playlist `update_time`; a card without either keeps `published_at`
empty and sorts last under Newest.

## Inputs and local artifacts

- Posts: `/Users/rwrotson/dev/uye/sbuebak-scraper/data/uyebark/posts.json`
- Playlists: `/Users/rwrotson/dev/uye/sbuebak-scraper/data/uyebark/playlists.json`
- Ledger: `server/var/uyebar-archive/ledger.json` (local, ignored by git)
- Report: `server/var/uyebar-archive/report.md` (local)
- Builder and curated decisions: `server/var/uyebar-archive/build_ledger.py` and
  `curation.py` (local; rerun from `server/` with
  `uv run python var/uyebar-archive/build_ledger.py`)

The ledger format is `uyebar-archive-ledger/1`. It contains `inputs` with both SHA-256
hashes, a decision row for every post and playlist, every author text once under `texts`,
and one `releases` object per card with a pinned `release_key`, `source_refs`, source ids,
date source, tags, links, and text ids. Release keys are reused on later runs through
`source_refs`.

## Stage 1 — sources and ledger

### Result (2026-12-13)

Inputs verified: 1 074 unique posts (sha256 `f93c441b…f1d2`) and 2 022 unique playlists
(sha256 `8afe36e5…9eee`). Every source row has a decision.

- Posts: 957 included (942 reviews, 15 album cards without text), 117 excluded —
  43 announcements, 11 editorial lists, 15 empty, 22 events, 25 mixes, 1 no-release.
- Playlists: 2 014 included, 8 excluded — 5 editorial, 1 mix, 1 empty, 1 no-release.
- Cards: 2 070. 966 have review text, 1 104 are cards without text (1 089 playlist-only,
  15 post album cards). 942 texts are stored; 22 texts are shared by several cards;
  2 cards have two independent texts.
- Merged sources: 944 cards have both a post and a playlist; 21 bundle playlists cover
  split releases. Four playlist records were duplicates; 14 post/playlist pairs were
  merged after a manual title check.
- Dates: 19 cards have no valid date (18 owner-only playlists without `update_time` and
  The Fall — The Marshal Suite); they are recorded in the report and will sort last.
- Conflicts: 24 material post/playlist title variants were reviewed and resolved in favor
  of the authorial post title; four metadata typos were corrected against the linked
  playlist. The eight post-linked playlist ids missing from the catalog are listed in the
  report.
- The current playlist export has no `updated_at`; VK `update_time` (Unix seconds) is used
  provisionally and must be rechecked on the next export.
- References and covers are intentionally absent: they belong to Stage 3 deadwax
  enrichment.

### Stage 1 acceptance

- Every row of both files has a decision: yes, checked by the builder and the report.
- Every included release has a confirmed artist and title: yes.
- The report breaks out reviews, cards without text, merged sources, and exclusions: yes.
- Release keys are pinned in the ledger and reused across reruns: yes, verified by two
  consecutive builds producing the same keys.

## Stage 2 — Archive in the database, API, and interface

- Use `reviews` as the release card; add `archive` to `ReviewStatus` and the SQL CHECK via
  Alembic. Add archive card metadata with a unique `release_key`, the historical date, and
  playlist sources; add VK posts with a unique VK id, source date, signature, and TipTap
  text; link cards and posts many-to-many. Source text stays on the post.
- Historical dates: latest linked post for post cards, latest valid VK playlist `update_time`
  when no post has a usable date. Convert Unix seconds to UTC and
  show the Moscow calendar date. A missing date stays `NULL` and sorts last under Newest.
- Public reads: include archive in lists, search, facets, slug/ID lookup, related releases,
  public covers, dossier, album player, and link previews. The shared visibility predicate
  allows `published` and `archive`. Add a public status and `vk_url`; make `published_at`
  nullable. Details return archive posts with date, signature, link, and rendered
  text/entities. Build the canonical post URL from the VK id, including the two posts
  without `post_url`. Use the id as the stable secondary sort key.
- Admin and reader: add Archive to the existing badge and filter. Show the source date and
  `Open in VK`; a card without text shows the tech part and References; a card with several
  texts shows each text with its date and link. Hide Telegram actions for Archive and
  return a conflict from send, schedule, and test-send. Disable the background lookup on
  opening an archive card. Regenerate OpenAPI and the client with `pnpm api:generate`,
  update mocks and docs.
- The new archive tables are Postgres-only: keep `migrate_sqlite` to the SQLite 0006 table
  set when checking and reading the source structure.

## Stage 3 — importer

- CLI: `uv run python -m app.tools.import_vk_archive` with explicit posts, playlists,
  ledger, and cache paths; `--dry-run` by default, `--enrich`, `--apply`.
- Dry run: hashes, source coverage, links, dates, TipTap documents, tech part, conflicts
  with the target database, and expected created/existing cards; read-only database access.
- Enrich: one deadwax lookup per confirmed `release_key` with artist, album, year, label;
  cache request, result, deadwax version, source, and chosen cover. Resume unfinished
  requests, at most two in parallel, retry temporary errors with `Retry-After`. Resolve
  identity conflicts against the tracklist and edition, fix the query in the ledger, and
  rerun that release. Authorial hashtags and verified links win; deadwax fills gaps.
- Apply: load the verified ledger and cache, require a pinned lookup source for every
  included release, write the dossier only on a confirmed match, otherwise import the card
  with the available tech part. Use the unique `release_key` and an import lock; skip loaded
  keys and keep later edits. Links, dossier, covers, and cards go in one transaction; on
  failure remove only files created by the attempt. Keep prepared paths in the cache and
  compare them with committed rows before a retry.
- Cover choice: leave `artwork_min_size` unset, take unique front-cover URLs, download
  candidates with the existing limits, measure real dimensions after EXIF and before
  normalization, compare width × height, and break ties by deadwax order. Store the winner
  through the normal store as a JPEG up to 2560 px with a thumbnail. Report the source URL
  and original size, or why there is no cover. VK supplies the catalog and posts; covers
  come from deadwax.
- Acceptance: run the CLI on a separate migrated database with a sample, then the full
  ledger. The sample covers a post+playlist match, a playlist-only card, a grouped post,
  two texts about one release, different editions, a long text, a lookup failure, and two
  covers that become the same size after scaling. A second `--apply` creates nothing. An
  artificial mid-run failure leaves no cards or files without rows. Tests use the existing
  fakes and `MockTransport`, never the network.

## Stage 4 — target database and verification

- Run `uv run poe check` in `server/` and `pnpm check` in `client/`; inspect in Vite.
  Report the checks actually run and any skips.
- Back up the target Postgres and the covers directory. Confirm the importer points at the
  target, migrate, and run `--apply` from the prepared cache. Restart FastAPI and confirm
  HTTP 200 on `http://127.0.0.1:8010/live` and `http://127.0.0.1:8011/`.
- Reconcile the database with the ledger by `release_key`, count public cards, and rerun
  `--dry-run` against the target. Open real examples in the reader and admin: a post date
  winning over a playlist date, a playlist-only date, the VK link, a shared text on two
  releases with different References, the cover, and a long text in full.
- Report source rows, cards with and without reviews, merged sources, exclusions, releases
  without confirmed References, without a cover, and without a valid date. The verified
  ledger fixes the final volume. No planning run performs a lookup or changes the database.

## Stage 2 — result (2026-12-13)

- Alembic `0003` adds `archive` to the review status CHECK and the Postgres-only
  `archive_cards`, `vk_posts`, and `archive_card_posts` tables. The revision was applied
  to the local database, checked on a fresh database (`test_upgrade_matches_the_orm_metadata`)
  and from `0002` (`test_archive_revision_upgrades_from_0002_and_accepts_the_status`), and
  the full downgrade still returns to `base`.
- `app.tools.migrate_sqlite` now copies only `SQLITE_TABLES` from a SQLite `0006` database;
  the archive tables are neither read nor counted.
- Public reads include `archive`: list, search, facets, related, slug and old-id lookup,
  covers, dossier, album playback, and link previews use one visible predicate
  (`published` or `archive`). Cards expose `status`, `vk_url`, and a nullable
  `published_at`; details expose every source post with its date, signature, VK URL, and
  rendered text/entities. `newest` sorts undated cards last with the id as the secondary
  key; the list cursor pages across that boundary.
- Admin responses include the release key, historical date, date source and reason, the
  primary VK URL, and read-only source posts with their rendered entities. The admin marks
  archive cards, filters by the new status, fixes the slug, hides the body editor, cover
  picker, and Telegram controls, and keeps the tech part editable.
- `publish`, `test_send`, and `schedule` answer 409 for archive cards before Telegram;
  opening the card no longer starts an automatic lookup, `POST /reviews/{id}/lookup`
  answers 409, and a queued `run_lookup` returns without touching the imported dossier.
- `pnpm api:generate` refreshed `client/openapi/openapi.json` and the typed client. The
  reader shows `Archive` with the Moscow source date and `Open in VK`, every source text
  with its own date and link, and `Undated` when the date is missing. The list tab shows
  `Archive · <date>` or `Archive · Undated`.
- Checks: `uv run poe fmt-check`, `lint`, `lint-imports`, `typecheck` and the full
  `pytest --cov -n 4` passed (607 tests, 99.25% coverage). The `-n auto` run hit transient
  Postgres teardown timeouts on the loaded machine; focused reruns passed. `pnpm check`
  passed (727 tests, API client up to date, lint/typecheck/CSS/architecture/dead code).
  FastAPI on `:8010/live` and Vite on `:8011/` answered 200.
- Acceptance covered by tests: public card with text and playlist-only card without text,
  archive filter, public References and cover, missing-date sorting and pagination across
  its boundary, 404 for draft/scheduled/missed, and archive send/schedule/test-send 409
  before the Telegram fake is called.

## Stage 3 — implementation and sample run (2026-12-13)

- Added `app.tools.import_vk_archive` with explicit `--posts`, `--playlists`, `--ledger`,
  `--cache`, `--covers-dir`, and `--report` paths. `--dry-run` is the default and only
  reads the database; `--enrich` and `--apply` are explicit modes. `--release-key` and
  `--limit` select subsets.
- Dry run verifies both hashes, every source decision and TipTap text, dates, source links,
  post conflicts, existing keys, and expected slug suffixes. On the full ledger it reported
  2 070 releases, 1 104 without text, 19 without a date, and no post conflicts.
- Enrich uses the existing deadwax adapter with the archive source subset and
  `artwork_min_size` unset through `DeadwaxLookup.lookup_archive`. The JSON cache keeps the
  request, full result, deadwax version, status, cover winner, attempts, prepared ids, and
  committed keys; it is written atomically after each release. Two releases run at a time;
  temporary failures retry with exponential backoff or a parsed `Retry-After`.
- Cover choice downloads unique front candidates, measures the real dimensions after EXIF
  and before normalization, picks the largest area, and keeps deadwax order on ties. The
  winner goes through `FileCoverStore` as a JPEG up to 2560 px plus a thumbnail. A unit test
  covers two candidates that both normalize to 2560 px; the larger original wins.
- Apply requires a cached outcome for every new release, skips existing `release_key`s,
  takes `pg_try_advisory_lock`, and writes one release per transaction: review, archive
  card, VK posts, links, dossier on a confirmed match, tech part, and cover. A failed release
  removes its cover directory and prepared cache entry; a synthetic bad image test left no
  card or file. A second apply created zero cards.
- Separate database `uyepar_archive_stage3` was created and migrated to `0003`. A sample of
  11 release keys was applied: 10 matched lookups, one no-match (Waffles 001–007), 10
  dossiers, 10 covers, 8 source posts, and 9 card-post links. The sample includes a
  post+playlist match, a playlist-only card with an `updated_at` date, the two Sciahri
  releases sharing one text, Mr. Mitch with two texts, two playlist editions of Dan Bodan,
  a 7 806-character text, the no-match card, and a card without text. Public list, detail,
  dossier, and cover endpoints returned 200 on that database.
- Checks: `uv run poe fmt-check`, `lint`, `lint-imports`, and `typecheck` pass; the full
  `pytest --cov -n 4` passed 616 tests at 96.42% coverage. `-n auto` remains flaky on the
  loaded machine (Postgres teardown and a cover-selection race); focused reruns pass.
- The full-ledger enrich is still running against the resumable cache; the full-ledger apply
  and target database work remain for Stage 4. No target database was changed.

### Source expansion and no-match retry (2026-12-14)

- The historical bulk pass used 18 sources. Current runs pin deadwax v0.8.0 and use
  `itunes`, `odesli`, `bandcamp`, `discogs`, `wikipedia`, `genius`, `albumoftheyear`,
  `bleep`, `boomkat`, `allmusic`, `pitchfork`, `quietus`, `ra`, `spotify`, `youtube`,
  and `soundcloud`. uyepress always uses [TRAWL](../agents/local-dev.md#trawl) for
  deadwax's browser-backed requests.
- Matching now accepts edition subtitles, features, and prefix/suffix variants of the artist
  and title; a year difference alone is recorded as a date note, not a no-match. The first
  full pass had 301 no-match entries, 34 of them only because of a reissue/compilation year
  and 16 because the source added a subtitle or feature credit. Those 301 are being
  re-evaluated with the expanded source set before the final apply.

### Full enrich result (2026-12-14)

- All 2 070 releases have a cached lookup: 1 862 matched, 208 no_match, 0 failed.
- Run `--enrich --retry-no-match` with the existing lookup cache to re-evaluate the
  remaining 208 no-match entries using v0.8.0. This refreshes the cache. A subsequent
  apply still skips cards already present in the selected database.
- The no-match retry converted 93 entries, including the reissue/compilation year cases and
  the edition/feature-title cases; 28 matched cards keep a date note in the report.
- 99 matched cards have no downloadable front cover; 208 no-match cards have no dossier or
  cover and will import with the ledger tech part.
- The full apply on the separate `uyepar_archive_stage3` database completed from this
  cache; the target database is still untouched.


### Full apply result (2026-12-14)

- Database `uyepar_archive_stage3` (recreated from `0001` to `0003`, no target data):
  2 070 reviews and 2 070 archive cards, 1 862 dossiers, 1 763 covers, 957 source VK
  posts, and 983 card-post links.
- Without a cover: 307 cards (208 no-match and 99 matched releases with no downloadable
  front cover). Without a valid date: 19. Without text: 1 104. Shared source texts: 22
  posts on more than one card; 2 cards have two independent texts.
- Cover winners by source: iTunes 708, Bandcamp 567, Deezer 200, MusicBrainz 140, Discogs
  137, Spotify 11. Original winning sizes run from 240 px to 7 270 px; stored files are
  capped at 2 560 px. Every stored cover file exists.
- A second `--apply` created zero cards; a full `--dry-run` reported 2 070 already present,
  zero to create, zero slug suffixes, and zero VK post conflicts. Duplicate slugs: zero.
- Public checks on the separate database: 2 070 cards across 21 cursor pages with no
  duplicate; undated cards sort last; detail, posts with dates/signatures, dossier, cover
  image and thumbnail, meta tags, filters, and related all answer 200. The no-text
  playlist-only card serves its tech part, dossier, and cover; the no-match Waffles card
  serves its text but answers 404 for the dossier and has no cover.
- Admin checks on the same database: the archive status filter finds the card; detail
  returns both Mr. Mitch texts with dates, signatures, TipTap bodies, and the canonical VK
  URL.
- The target `uyepress` database still has zero `archive_cards`. Stage 4 was not started.

## Audit follow-up — Stage 1 verified (2026-12-14)

- Rebuilt the local ledger and report from the two pinned source exports. VK playlist
  `update_time` supplies 1,999 source dates. The latest valid post timestamp takes
  precedence. Nineteen cards remain undated.
- Restored the original listening URLs in all 66 flagged posts, including PC Music
  Volume 2. Import tech mapping keeps supported listening services in their slots and
  preserves other original URLs as extra links.
- An in-memory rebuild reproduced all 2,070 release keys. Import validation reconciles
  source IDs, decisions, release links, historical dates and source texts. The read-only
  dry run found all 2,070 cards on the separate verification database and identified all
  2,070 enrichment cache entries as stale against deadwax v0.8.0.
- Full server `poe check` passed with four workers, 617 tests and 95.34% coverage.
  FastAPI was restarted and both `:8010/live` and `:8011/` returned 200. Client code
  did not change in this stage.
- Next audit stage is the Archive source-link and shared-text fix. The importer
  concurrency, matching and offline cover work follow in Stage 3.

## Audit follow-up — Stages 2 and 3 (2026-12-14)

- Stage 2 now links the newest post or the dated playlist from the public card.
  New imports store authorial text once in VK posts. The server check passed with
  617 tests, and all 11 focused reader tests passed.
- Stage 3 adds a dedicated PostgreSQL lock connection and SHA-256 verified cover
  bytes for offline apply. A live import in the new `uyepress_archive_recheck_20261214`
  database verified three cards, three v0.8.0 dossiers and covers, four post links,
  and zero duplicated review bodies. All 12 focused importer tests passed.
- Full v0.8.0 enrichment and offline apply are still in progress against the separate
  verification database. Stage 4 is pending.

### Complete source coverage (2026-12-14)

- The earlier real pilot verified persistence and cover files in a scratch database. Its
  lookup cache predates the complete-source requirement and is excluded from production.
- Enrichment now selects all deadwax album adapters, checks their availability before
  lookup, and treats adapter errors as incomplete even if other sources returned a match.
  A completed absence is valid. Unresolved errors stop enrichment after the current batch.
  The cache is saved per release and resumes unfinished work. Apply uses the versioned
  cache offline and refuses incomplete source coverage before writing.
- The strict preflight identified missing Last.fm and SoundCloud credentials. Configure
  them in the server environment and use a new cache path for the full rerun. The earlier
  background trial was stopped. Stage 4 is pending.

- Last.fm is excluded from archive enrichment and SoundCloud is configured. Preflight
  verified all 27 selected album adapters are ready. The one-shot rerun uses the
  configured-sources cache and applies only to the separate
  `uyepress_archive_sources_20261214` database after successful enrichment.

### Resumable enrichment follow-up (2026-12-14)

- Cache v5 records confirmed adapter outcomes after each lookup attempt. After three
  attempts an incomplete release stays queued while other releases continue, with two
  releases in flight. The final queue lists release keys, sources, and reasons and makes
  `--enrich` exit with code 2 when anything remains pending.
- The pinned client supports replay at release granularity. Confirmed releases and
  completed lookups awaiting cover selection are reused. The required upstream
  checkpoint and replay API is described in the [deadwax guide](../agents/deadwax.md#archive-resume).
- Offline apply validates the full selected batch, including local cover hashes and
  image decoding, before the first write. It skips existing release keys.
- The 27 focused tests passed with fakes, mock HTTP responses, and a disposable Postgres
  database. They cover continuing after a source failure, cancellation and restart,
  reuse of complete releases, and rejecting an incomplete batch before writes.
  Full server `poe check` passed with four workers, 627 tests, and 96.57% coverage.
  After the FastAPI restart, `:8010/live` and `:8011/` returned 200. Live source
  diagnostics and target import remain separate sessions.

### Source diagnostics follow-up (2026-12-14)

- Live per-source diagnostics on `0comeups-one-deep` and `18-artists-untitled` confirmed
  the archive failures were mostly budget-driven: `lookup_config()` never passed the
  adapter timeout to deadwax's per-request HTTP timeout, so TRAWL scrapes kept a 13 s
  ceiling regardless of `UYEPRESS_DEADWAX__ADAPTER_TIMEOUT`. Wiring the timeout let
  beatport, forcedexposure, bleep, boomkat, allmusic, and albumoftheyear complete on both
  releases (beatport, boomkat, and albumoftheyear matched `0comeups - One Deep`).
- Phonica (Sucuri 403 on the search API path, tier 3, 1.6–2.3 s) and Rate Your Music
  (403 at max tier or `about:neterror`) refuse the TRAWL browser deterministically, so
  they are excluded from archive enrichment by user decision, like Last.fm. Re-check them
  with single-source lookups after a TRAWL image or egress change. TRAWL browser pool
  stays at 1: two browsers drive the container to its 3 GiB memory limit.
- `deadwax[stealth]` (curl-cffi 0.17.1) is installed for the impersonate transport;
  it does not beat Beatport's Cloudflare, which the browser tiers solve in 36–60 s,
  so strict runs should use `UYEPRESS_DEADWAX__ADAPTER_TIMEOUT=90`.

## Multi-release cards — Stage 1 verified (2026-12-15)

- The ledger accepts one to four catalog identities per card. Enrichment keeps the
  original v5 key and request for existing single-release cards and uses numbered
  part keys for bundles. Retry, confirmation, cover selection, and the final queue
  run per part. Bundle-wide listening links cannot confirm individual releases.
- A read-only check reconciled all 2,070 ledger cards with both VK exports. All 109
  entries in the working cache remain current. Of those, 73 are complete, 17 await
  cover selection, and 19 await a retry. The cached covers of the complete entries
  passed hash verification.
- All 40 importer tests passed. The full server `poe check` passed with four workers,
  649 tests, and 96.73% coverage. After the FastAPI restart, `:8010/live` and `:8011/`
  returned HTTP 200. Client code did not change.
- Stage 2 adds Postgres part storage and offline apply. Every selected part must
  finish enrichment as `matched` or `no_match` before apply can write the batch.
  Live enrichment remains paused.

## Multi-release cards — Stage 2 verified (2026-12-15)

- Postgres revision `0004` adds archive release parts. Apply verifies all selected
  cache entries before writing and stores each bundle in a single transaction.
  A bundle can contain both matches and completed absences. A failed part blocks
  the batch. The review's main cover is the first part's cover.
- Tests exercised upgrade and downgrade from `0003`, metadata parity, an interrupted
  second cover, retry, and a bundle whose first part has no cover.
- Full server `poe check` passed (651 tests, 96.79% coverage). FastAPI started against a
  dedicated scratch database at `0004`. `:8010/live` and `:8011/` returned HTTP 200.

## Multi-release cards — Stage 3 verified (2026-12-15)

- The public detail and admin expose ordered parts. The reader shows the part covers
  together and groups the reference identities, summing source counts across distinct
  parts. The album player follows the same bundle restriction in the UI and API.
- API tests verify visibility of secondary part covers, the first cover in lists and
  Open Graph, reference sanitization, and admin cover guards. The typed client and
  OpenAPI were regenerated.
- The full server `poe check` passed (652 tests, 96.81% coverage), `pnpm check` passed
  (730 tests), and Playwright passed all 56 tests with two workers. FastAPI was restarted
  on the scratch database. Both local health probes returned HTTP 200.

## Multi-release cards — Stage 4 live verification (2026-12-15)

- The local curation builder reproduces 2,069 cards. The four bundles contain 11 ordered
  catalog releases. The Actress playlist and post share the post card's existing key.
- The targeted run stored 22 outcomes for each of the 11 new part keys and preserved all
  109 prior cache entries. Spotify rate-limited every new part. The final queue lists 29
  unresolved part-source pairs in the scratch run's targeted report.
- Dry-run identifies each of the 11 blocked parts. Strict apply exited with code 2 and
  left zero archive cards, parts, and covers in the scratch database. The target and the
  earlier archive recheck databases stayed outside the run.
- A four-part fixture in Vite verified cover order, a square missing-cover placeholder,
  grouped references, and summed source counts at 1440 and 390 pixels in both themes.
  The final server gate passed (652 tests, 96.81% coverage) and `pnpm check` passed
  (730 tests). Both health probes and the admin sign-in through Vite returned HTTP 200.
- The live retry after the Spotify cooldown completed all 11 part lookups with 11
  matches and 11 cached covers. All 109 prior entries were unchanged before batch
  resumption. The report records date differences for Mecanica I (2013 versus 2014)
  and Aman!!! (2018 versus 2020).
- Apply on `uyepress_archive_parts_scratch_20261215` created four archive cards, 11
  parts, and 11 covers. A repeat apply created zero cards. Vite verified each detail,
  secondary cover URLs, first-part covers in the list and Open Graph, per-part
  references, and the admin statuses. The four-part detail passed the 1440 and 390
  pixel checks in both themes. Both local health probes returned HTTP 200.
- The 150-card window resumed against the shared cache after acceptance. At launch,
  78 of 157 lookup entries needed work, including 17 awaiting cover selection. The
  local continuation saves its report, remaining queue, and exit status under
  `recheck/multi-parts`.

## Target import of the ready window — 136 cards (2026-12-15)

- The resumed batch-150 run finished with 136 of 150 cards complete and 14 failed
  releases (23 part-source pairs, all beatport 304/Cloudflare/timeout and odesli
  `unexpected song.link page data`; exit 2). The run read the ledger before the
  04:47 rebuild, so its "136 completed" counted seven cards whose confirmed
  title queries (`3198e68`, `d7b4e6d`) had just changed: against the current
  ledger those seven cache entries are stale and apply would refuse them.
- A targeted `--release-key` enrich of the seven stale cards against the shared
  cache matched all seven with their confirmed queries and selected covers
  (`recheck/query-refresh-7.md`); 14 failed cards stayed excluded. The readiness
  helper `recheck/select-complete.py` reproduces the apply-time checks and lists
  exactly 136 ready keys for the window.
- Backups before the first write: `pg_dump` of `uyepress` and a tar of the
  application covers directory under `recheck/backups/`. The target was migrated
  `0003 -> 0004` (archive release parts) and previously held three reviews
  (two drafts, one published), zero archive cards, zero VK posts.
- Dry-run with the 136 keys against the target: 136 to create, zero slug
  suffixes, zero VK post conflicts, zero missing, stale, incomplete, or invalid
  cover cache entries. `--apply` then created 136 cards, 132 matched lookups,
  11 confirmed no-match parts, 121 dossiers (the 11 bundle parts keep theirs in
  `archive_release_parts.dossier`), 114 archive covers, 56 VK posts with 56
  card-post links, 11 bundle parts, 2 undated cards, 82 cards without text
  (`recheck/target-apply-136.md`). A repeat apply created zero cards.
- FastAPI was switched from the scratch agent (`dev.uyepress.archive.parts`,
  `uyepress_archive_parts_scratch_20261215`) to the standard
  `dev.uyepress.local` against the target `uyepress` database; `:8010/live` and
  `:8011/` answered 200.
- Public API spot checks: the list totals 137 with the archive filter and
  paginates 100 + 37 across the undated boundary; undated
  `bamboo-music-bamboo-music` and `akira-inoue-kakuuteienron` sort last. The
  four-part `33-10-3402-mecanica-i-iv` detail returns ordered parts with part
  covers (image URL 200) and the historical date; the refreshed
  `18-artists-untitled` serves dossier tags, service links, playable albums,
  and a 2560 px cover; the no-match `babyfather-419` serves its text with only
  VK tags and the original listening link. Admin sign-in stays a browser step
  for the user: the same-origin CSRF guard answers curl with 403 by design.
- Follow-up: the 14 failed window cards await the beatport/odesli source fix;
  the remaining ~1 919 ledger cards are unenriched. An importer update mode is
  planned so this applied window can be rewritten from newer cache data.

## Importer update mode (2026-12-15)

- `--update-existing` (only with `--apply`) rewrites selected releases already
  present in the database instead of skipping them. One transaction per release
  under the same import lock rewrites the ledger queries, tech and auto tech
  parts, lookup status and error, the historical card fields, source post links,
  the dossier, bundle parts, and covers; the slug, review status, and body stay
  untouched, and a changed authorial VK post body is still a hard error. A
  confirmed absence drops the dossier and cover. Covers keep their deterministic
  ids and stored covers the fresh import no longer selects are deleted with
  their files; cover files an attempt actually wrote are removed again when the
  transaction fails. The report and CLI print `Created` and `Updated`
  separately, and `--update-existing` without `--apply` is refused.
- `sync_source_posts` and `replace_dossier` are shared by the create and update
  paths; the create path no longer duplicates the VK post and dossier blocks.
  Seven focused tests cover the rewrite of a matched card, the confirmed
  absence, slug preservation with and without the flag, the authorial post
  guard, bundle part replacement with stale cover cleanup, and the CLI wiring.
- The full `uv run poe check` passed with four workers: 678 tests, 96.76%
  coverage. FastAPI was restarted and both `:8010/live` and `:8011/` answered
  HTTP 200. Client code did not change.
- Live acceptance on the local target: `--apply --update-existing` with the
  136 imported keys reported `Created 0, Updated 136`
  (`recheck/target-update-136.md`). Every database count was unchanged after
  the rewrite (139 reviews, 136 archive cards, 11 parts, 56 posts and links,
  121 dossiers, 114 archive covers) and the reader served the same card data,
  including the four-part bundle with its part covers.

## 100-card enrichment batches — night run (2026-12-15)

- Local tooling under `recheck/batches/` (gitignored) drives the shared-cache
  enrichment in 100-card windows. `run-batch.sh` snapshots the window, refreshes the
  batch problems file carrying the previous batch's agent notes, runs the importer
  with `--enrich --limit <window>`, refreshes the problems file after every 50
  processed parts (agent notes survive each refresh), retries once after a
  `Retry-After` or 15-minute cooldown on a non-zero exit, writes the final problems
  file, advances `state.json`, and moves on after a 10-minute pause; `--chain N`
  repeats. A mass-failure breaker stops the chain when unresolved keys grow by more
  than 10 over the batch start or failed pairs exceed half the work set.
  `batch-tool.py refresh` regenerates a problems file from the cache without moving
  state, and `collect` merges every batch file into one view.
- Night run, `--chain 5` from window 150. Batch 001 resumed the stopped partial run
  from the cache and completed window 250: 100 new cards — 86 matched, 7 no-match,
  6 unconfirmed editions, 1 failed; 4 matched without a cover, 4 date notes. Nine of
  the 14 carried keys resolved — the beatport 304 series cleared for good — and
  unresolved fell 14 → 6 (the five odesli carries plus new `burial-rival-dealer`).
- Batch 002 completed window 350: 100 new cards — 71 matched, 6 no-match, 6
  unconfirmed, 17 failed; 6 without a cover, 4 date notes; no carried key resolved.
  All 17 failures share one root cause, and the breaker stopped the chain on the
  unresolved-growth metric (6 → 23 against a limit of 6 + 10); the failed-pair
  metric stayed quiet (23 of 106 work pairs). Batches 003–005 were not started.
- The 17 failures are odesli `unexpected song.link page data`: during the run,
  song.link served structurally different `__NEXT_DATA__` for those records, which
  deadwax v0.9.0's `NextData` validation rejected — six attempts per card,
  deterministic, while neighboring releases scraped fine (55 of 72 odesli scrapes
  succeeded in the same window). Replayed after the run through the exact adapter
  path (Spotify seed via TRAWL tier 1), the pages for Charli XCX — Vroom Vroom,
  Claro Intelecto — Peace of Mind, and the legacy Animal Collective — Feels all
  validate again, so the failure was a transient song.link page state, not a block.
  Next step: rerun the unresolved keys with a single batch; a deadwax issue (with
  the page snapshot) only if a fresh retry still fails; odesli exclusion is a user
  decision and unwarranted.
- Outside odesli, one card: `burial-rival-dealer` — allmusic "the AllMusic page
  names no record", deterministic across 12 attempts; a single-card adapter edge
  case queued as a deadwax follow-up.
- Night totals: 200 new cards, 157 matched, 13 no-match, 12 unconfirmed editions, 18
  newly failed cards; 10 matched without a cover, 8 date notes; unresolved carried
  forward: 23 keys (22 odesli, 1 allmusic). `--enrich` wrote to the shared cache
  only, and the target database stayed untouched. Both health probes returned
  HTTP 200.

## Night-window target import — 288 cards (2026-12-15)

- Readiness for the enriched night windows came from `recheck/select-complete.py`
  over window 450: 424 ready cards, 26 blocked — the 22 odesli keys whose cached
  song.link pages are poisoned error shells, `burial-rival-dealer` on allmusic, and
  the three batch-003 cards still mid-flight when that run was stopped. The dry run
  with the 424 keys against the target reported 288 to create, zero slug suffixes,
  zero VK post conflicts, and zero missing, stale, incomplete, or invalid cover
  entries. Backups first: `pg_dump` of `uyepress` and a tar of the covers directory
  under `recheck/backups/` (`*-pre-apply-2`).
- `--apply` created 288 archive cards (`recheck/target-apply-424.md`). After the
  write: 427 reviews, 424 archive cards, 195 VK posts with 197 card-post links,
  373 dossiers, 364 cover rows, 4 undated cards; 229 of the new cards have no
  source text; across the selection 382 lookups matched, 49 completed without a
  match, 0 failed. A repeat apply created zero cards.
- The apply exposed a local configuration trap: `server/.env` currently sets
  `UYEPRESS_DATA_DIR` to the stage-3 verification directory, so the importer wrote
  the 234 stored cover pairs into `var/uyebar-archive/stage3-data/covers`, while
  the running FastAPI agent — started before that line was added — still serves
  covers from the default application data directory, and every new cover image
  answered 500. All 468 files were relocated byte-identically into the application
  covers directory (SHA-256 spot-checked against the store copies; one pair absent
  from the stage-3 copy was restored from its prepared pair under
  `recheck/shared-sources/covers`), and cover images and thumbnails answer 200
  again.
- Public spot checks: the list totals 425, and detail, dossier, related, cover
  image, and thumbnail endpoints answer 200 for the night cards, with the known
  no-cover cards correctly reporting none. Both health probes returned HTTP 200.
- Follow-up: revert or override the `UYEPRESS_DATA_DIR` line in `server/.env`
  before the next FastAPI restart or importer run, or covers are written to and
  served from the stage-3 directory again; the 26 blocked cards await the odesli
  cache eviction and a fresh enrich run on deadwax v0.9.1.

## Poisoned cache eviction — batch 003 (2026-12-15)

- The night failures had a second layer beyond the transient song.link page state:
  deadwax's HTTP response cache (`recheck/lookup-data/deadwax-cache.sqlite`) stored
  the song.link error shells — 200 responses of 17.8 KB whose `__NEXT_DATA__` is
  `pageProps: {cookies, error, pageData: {facebookPixelId: null}}`, which fails the
  odesli `NextData` validation with exactly the recorded one error (missing
  `entityUniqueId`). With a roughly 7-day TTL, every later attempt replayed the
  shell: the 22 blocked odesli keys kept failing on cache hits while the live pages
  were healthy again, which direct TRAWL probes bypassing the cache had masked.
  `burial-rival-dealer` was the same pattern on allmusic — a cached 7.4 KB stub
  instead of the album page, producing "the AllMusic page names no record".
- Eviction deleted exactly the 22 `album.link/s/*` shells under 20 KB and the two
  allmusic stubs (`rival-dealer`, `101`), after dumping all 24 rows to
  `recheck/backups/deadwax-cache-poisoned-rows-20261215.json` for reproduction.
- Batch 003 then completed window 450 in one pass: importer exit 0, 450/450 releases
  complete, pending pairs zero, unresolved 23 → 0. All 23 carried keys resolved —
  the 22 odesli cards and `burial-rival-dealer` matched on fresh pages, and the
  three cards left mid-flight by the stopped run closed; no new source failures.
  The 100 new cards: 86 matched, 7 no-match, 7 unconfirmed editions, 0 failed,
  5 without a cover, 3 date notes. `state.json` advanced to window 450, batch 004.
- Lesson recorded in the batch hot notes: when one source fails deterministically
  across runs, check the deadwax response cache for that URL before blaming the
  live site. No deadwax issue while the shells stay gone; the dumped rows are the
  reproduction material if they return. Both health probes returned HTTP 200.

## Overnight chain batches 004–005, stopped at the 650 boundary (2026-12-16)

- The next overnight chain (`--chain 5` from window 450) ran two batches before a
  planned stop at the window-650 boundary: a watcher watched `state.json` and
  SIGTERM'd the runner inside the ten-minute cooldown before batch 006, with no
  importer in flight.
- Batch 004 completed window 550: 100 new cards — 85 matched, 6 no-match, 9
  unconfirmed editions, 0 failed, 13 without a cover, 2 date notes. Three transient
  transport pairs from the first pass (boomkat Cloudflare on `dj-katapila-trotro`,
  beatport/boomkat on `dj-koze-amygdala`) all closed on the single retry;
  unresolved stayed zero.
- Batch 005 completed window 650: 100 new cards — 69 matched, 8 no-match, 22
  unconfirmed editions, 1 failed, 3 without a cover, 1 date note. The second half
  of the first pass hit a transient egress outage — 65 failed pairs fanned across
  many sources at once (wikipedia, spotify, discogs, deezer, kexp, soundcloud,
  beatport, boomkat, bleep) with connect errors, not source-specific blocks; the
  network recovered within minutes and the retry closed 64 of 65. The one
  survivor, `erotek-e-ectro-bytes-exe`, is a persistent boomkat Cloudflare wall
  (6 attempts) carried to the next batch; its other 21 sources are complete.
- The mass-failure breaker never tripped. Chain totals for the night: 200 new
  cards, 154 matched, 14 no-match, 31 unconfirmed editions, 1 newly failed card;
  16 without a cover, 3 date notes; unresolved carried forward: 1 key. Position:
  window 650, next batch 006. Both health probes returned HTTP 200 after the
  stop.

## Second overnight chain — windows 750–1150 (2026-12-16)

- The 500-card overnight chain from window 650 completed all five batches
  (006–010) without tripping the breaker; position advanced to window 1150 of
  2,070, next batch 011, unresolved 5.
- Every batch hit a mid-pass failure wave on the browser-backed shops — 57, 19,
  31, 29, and 45 pairs (albumoftheyear, boomkat, beatport, bleep, allmusic) plus
  odesli rate limits — the TRAWL browser fingerprint wearing out under sustained
  nightly load. A TRAWL restart during the batch-006 cooldown and the runner's
  single retry after each 15-minute cooldown recovered essentially all of them;
  the waves are a stable pattern the retry design absorbs, not a breaker case.
- Batch counters (100 new cards each): 006 — 76 matched, 7 no-match, 17
  unconfirmed; 007 — 85/10/5; 008 — 86/10/4; 009 — 82/9/9; 010 — 86/7/3 with 4
  newly failed. Night totals: 415 matched, 43 no-match, 38 unconfirmed editions,
  4 newly failed, 24 without a cover, 13 date notes.
- The four new failures in batch 010 are `wikipedia: cirrussearch-too-busy-error`
  on four cards — Wikipedia's search API throttling on its side; the next window's
  retries should close them. `erotek-e-ectro-bytes-exe` remains the one persistent
  carry: a boomkat Cloudflare wall that survived 36 attempts across five batches,
  including a fresh TRAWL browser — now a user decision (egress change, manual
  lookup window, or source exclusion like Phonica/RYM), not a pipeline problem.
- Final hot notes with per-batch results and root-cause groups are in every
  `batch-00*.problems.md`; both health probes returned HTTP 200.

## Third overnight chain — breaker at window 1350 (2026-12-16)

- The 500-card chain from window 1150 stopped on the mass-failure breaker after
  two batches. Batch 011 completed window 1250 — 100 new cards: 77 matched, 11
  no-match, 7 unconfirmed, 5 newly failed, 5 without a cover, 4 date notes;
  unresolved 5 → 10. Batch 012 completed window 1350 — 100 new cards: 64 matched,
  10 no-match, 4 unconfirmed, 22 newly failed, 5 without a cover, 3 date notes;
  unresolved 10 → 32, past the breaker's growth limit of 10 + 10, while the
  failed-pair metric stayed quiet (64 of 110). Batches 013–015 were not started.
- Two simultaneous service outages drove the growth, and the retry correctly
  could not fix either within its 15-minute cooldown. Spotify's quota exhausted
  after three heavy nights: `rate_limited: asked to wait ~20500 s` on 20 cards,
  the deadline recorded in the cache and self-healing around 02:45 MSK on
  2026-12-17. Wikipedia's CirrusSearch API answered "Search is currently too
  busy" for 11 cards through the evening; a post-breaker probe showed it healthy
  again. Both are wait-and-retry classes — no deadwax or app change is needed.
- The one persistent carry remains `erotek-e-ectro-bytes-exe` on the boomkat
  Cloudflare wall (48 attempts across seven batches) — a user decision (egress
  change, manual lookup window, or source exclusion like Phonica/RYM).
- Recommendation: relaunch batch 013 after the Spotify deadline passes so one
  pass closes the 32 carries; both batch hot notes record the per-root-cause
  directions. Chain position: window 1350, next batch 013, unresolved 32.

## Fourth chain on deadwax v0.9.2 — breaker at window 1549 (2026-12-17)

- The morning resume session (`recheck/batches/resume-20261217.log`) waited out
  the Spotify deadline and closed all 36 targeted cards — the 20 rate-limited
  carryovers and 16 curated query overrides (32 matched, 5 confirmed no-match,
  0 failed), moving the window to 1349 after the ledger re-curation.
- The next 500-card chain ran through the new app tool
  (`app.tools.enrich_vk_archive_batches`) on deadwax v0.9.2 with the
  edition-confirmation improvements and the source-cooldown chain stop. Batch
  013 completed window 1449 almost perfectly — 100 new cards: 85 matched, 15
  no-match, 0 newly failed, 3 without a cover, 6 date notes; only the persistent
  `erotek-e-ectro-bytes-exe` boomkat wall carried.
- Batch 014 completed window 1549 with a browser-shop wave: 56 pending source
  pairs across 21 cards (boomkat 13, beatport 12, albumoftheyear 10, bleep 10,
  odesli rate limits 9, allmusic 2) — the same fingerprint burnout profile as
  batch 006. Unresolved grew 1 → 21 past the breaker's limit of 11; the new
  tool stopped the chain cleanly (exit 2) and batches 015–017 did not start.
  Batch 014 counters: 64 matched, 16 no-match, 20 newly failed, 4 without a
  cover, 5 date notes.
- Recommendation: restart the TRAWL container for a fresh browser fingerprint
  and relaunch — batch 006's identical wave closed 56 of 57 pairs on the first
  retry after exactly that. `erotek-e-ectro-bytes-exe` remains the one user
  decision (48+ attempts, boomkat Cloudflare wall). Chain position: window 1549,
  next batch 015, unresolved 21.

## Target import of the enriched backlog — 1138 cards (2026-12-17)

- Before applying, the running enrichment chain was stopped cleanly (SIGTERM; the
  batch tool cancelled and confirmed "Resume with the same arguments"), and its
  partial batch-015 pass had already closed the whole batch-014 shop wave on the
  freshly restarted TRAWL browser — all 20 cards matched or completed as
  no-match, leaving `erotek-e-ectro-bytes-exe` the only pending carry.
- `select-complete.py` over window 1649 listed 1562 ready cards (87 blocked:
  the never-resolving `erotek` and the window tail batch 015 had not reached).
  The dry run reported 1138 to create with zero slug suffixes, VK post conflicts,
  stale entries, or invalid covers. Backups first: `pg_dump` and a covers tar
  under `recheck/backups/` (`*-20261217-pre-apply-3`).
- `--apply` created 1138 archive cards (`recheck/target-apply-1562.md`); a repeat
  apply created zero. The target now holds 1565 reviews, 1562 archive cards, 13
  release parts, 722 VK posts with 734 card-post links, 1350 dossiers, 1281 cover
  rows, 11 undated cards; the public list totals 1563. Spot checks over ten new
  cards answer 200 for detail, cover image, and thumbnail.
- Cover files needed a sync again, for a new reason: the December 17 importer
  commit builds the cover store from `--covers-dir`
  (`FileCoverStore(paths.covers)`), so the apply keeps stored covers inside the
  shared candidates directory instead of the application data directory the
  reader serves from. The `.env` data dir line was already fixed to point at the
  application directory; all 1834 file slots for the new covers were copied
  byte-identically from `recheck/shared-sources/covers` into the application
  covers directory (the December-14 stage3 leftovers were not needed). Future
  target applies should either pass the application covers directory as
  `--covers-dir` (with candidates pre-placed there) or repeat this sync.
- After the apply, the enrichment chain was relaunched with the same arguments
  and resumed batch 015; both health probes returned HTTP 200.

## Fifth chain — clean 015, rate-limit stop at 1749 (2026-12-17)

- The relaunched chain ran two batches. Batch 015 completed window 1649 with zero
  new failures — the first fully clean batch of the pipeline — after the TRAWL
  restart before the chain kept the browser shops from challenging at all.
  Only the persistent `erotek-e-ectro-bytes-exe` carry stayed pending.
- Batch 016 completed window 1749 with a different wave: 22 newly failed cards
  dominated by odesli rate limits (song.link answering HTTP 429 with waits of
  148–369 seconds) and five wikipedia CirrusSearch "too busy" pairs — the
  short-cooldown class, recorded in the cache with their deadlines, not browser
  challenges and not cached poison (cache reasons were checked: `rate_limited`,
  not page-data errors). Unresolved grew 1 → 23 past the breaker limit of 11 and
  the chain stopped cleanly (exit 2); batches 017+ did not start.
- The batch hot notes now record the three distinct wave classes learned across
  the nights: browser-shop challenges (fix: TRAWL restart), short rate limits
  (fix: wait or relaunch), and cached error shells (fix: evict the poisoned
  rows from `deadwax-cache.sqlite`). Position: window 1749, next batch 017,
  unresolved 23 — all with expired deadlines except `erotek`.

## Batch runner and source response handling — verified (2026-12-15)

- deadwax v0.9.1 classifies Odesli error envelopes, persists retry deadlines, and
  checks AllMusic release identity before caching the page. The full check
  passed 2074 tests at 97.47% coverage, and the strict docs build passed.
- The tracked batch command preserves the 22-source apply gate and resumes
  from the shared cache and the active window snapshot. The uyepress full
  check passed 704 tests at 96.74% coverage with the released dependency.
  FastAPI was restarted, and both local health probes returned HTTP 200.
- A read-only check accepted the legacy batch 003 snapshot at window 450.
  The live invocation returned the cache-lock error while the earlier shell
  run held the shared cache. The live retry is pending that run's completion.

## Batch 018 resumed after disk exhaustion (2026-12-17)

- Resumed the original snapshot with deadwax v0.9.2 and the shared lookup cache.
  The runner finished window 1949 with 1893 ready cards, up from 1873 at resume.
  All parts in the snapshot were reached. The queue grew from 14 parts in
  `state.json` to 56, so the mass-failure breaker stopped the chain with exit 2.
- The 56 parts have 70 pending source pairs: AllMusic 42, Album of the Year 23,
  Boomkat 2, Wikipedia 2, and Bleep 1. In 60 of those pairs, the adapter could
  not identify a release on the returned page. The final report lists no active
  retry deadline.
- The report and saved state agree on the 56 unresolved keys. Batch 019 is next,
  with 119 cards beyond the completed window in the 2068-card ledger. FastAPI,
  Vite, and TRAWL returned HTTP 200 after the run. The data volume had 5.4 GiB
  available at the final check. No cards were applied to PostgreSQL.

## Album of the Year parser fix verified (2026-12-17)

- The deadwax adapter reads the full artist credit from the album header and
  shares that identity check with HTTP cache validation. A page missing the
  credit fails validation even when its recommendations list other artists.
- A read-only replay parsed all 1275 cached Album of the Year release pages.
  The parser returned Various Artists for all 35 compilation pages, including
  23 that previously failed and 12 that picked an artist from another block.
- The full deadwax check passed 2090 tests at 97.49% coverage. Local FastAPI
  `/live` and Vite `/` returned HTTP 200. Archive rechecks and the uyepress
  dependency update are pending.

## Numbered album comparison verified (2026-12-18)

- deadwax commit `924364d` exports `same_numbered_album_title()`. It uses the
  existing album-series parser and checks the version. Tests cover equivalent
  numbering for Disco Mantras, New Beta, and Movement Building, plus different
  volumes, release-year suffixes, and different remix credits.
- The full deadwax check passed 2099 tests at 97.49% coverage, and the strict
  docs build passed. Local FastAPI and Vite returned HTTP 200.
- The AllMusic HTML probe could not start because Docker's engine failed with
  ENOSPC and TRAWL was unreachable. The Album of the Year fix is in deadwax
  commit `6dfb01e`. Integration and archive rechecks remain pending.

## Source fixes released and pilot verified (2026-12-18)

- Docker Desktop recovered after terminating its hung processes and restarting
  it. TRAWL returned HTTP 200 on the three AllMusic compilation pages used
  to reproduce the bug. Their album headers contain a plain-text Various
  Artists credit. The parser now reads it from the album header.
- deadwax v0.9.3 includes the AllMusic and Album of the Year fixes, numbered
  title comparison, and TRAWL envelope diagnostics. Its full check passed
  2101 tests at 97.49% coverage. Uyepress pins the release and the server check
  passed 720 tests at 96.65% coverage. FastAPI, Vite, and TRAWL returned HTTP 200.
- The pilot matched 3AM Spares, Brainfeeder X, and Disco Mantras Vol. 1. Erotek
  still has an unresolved Boomkat challenge. The local ledger rebuild verified
  all 2068 release keys and preserved the original source decisions and texts.

- The targeted refresh corrected the compilation credit in `18-artists-untitled`
  and `various-artists-club-chai-vol-1`. The refreshed Movement Building Vol. I
  dossier contains Vol. I links. The local curation now changes 28 cards.
- Batch 019 opened window 2049 with 180 pending parts. It was interrupted after
  Hard Wax began answering HTTP 503 with a maintenance page on every sampled
  route. The runner preserved the active snapshot. TRAWL uses one browser and
  deadwax uses adapter concurrency 1 after the browser pool reached its limit.
