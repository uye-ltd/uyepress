# Plan: UYEBAR archive migration

## Goal

Turn the UYEBAR VK community into one Archive card per confirmed release, readable in the
admin and in the public reader. Posts and playlists are merged; the author's post text wins
where both exist. Every release gets a deadwax lookup, stored References, and the front
cover with the largest real resolution. The card date comes from the latest linked post,
else from the latest playlist `updated_at`; a card without either keeps `published_at`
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
- Historical dates: latest linked post for post cards, latest valid playlist `updated_at`
  for playlist-only cards. Accept ISO 8601 with a timezone and Unix seconds; store UTC and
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
