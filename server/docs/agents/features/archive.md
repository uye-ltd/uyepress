# Archive cards, VK source posts, and historical dates

Read alongside the [reviews](reviews.md) and [public reader](reader.md) guides. The data
comes from the UYEBAR VK community: the migration ledger and importer are described in
[docs/plans/uyebar-archive.md](../../../../docs/plans/uyebar-archive.md).

## Modules

| Module | Holds |
| --- | --- |
| `src/app/infra/models.py` | `ArchiveCard`, `VkPost`, `ArchiveCardPost`, and the `archive` value of `REVIEW_STATUSES` |
| `src/app/services/reviews.py` | `ArchiveMetadata`, `ArchivePost`, the archive branch of `Review`, and the lookup and slug guards |
| `src/app/services/reader.py` | archive cards, rendered source posts, and the newest sort that leaves undated cards last |
| `src/app/infra/repositories.py` | `archive_from_row`, eager loading of archive metadata, and archive rows in the admin review |
| `src/app/infra/reader.py` | `SqlPublishedReviews` over `published` and `archive` rows |
| `src/app/api/v1/schemas.py` | `AdminArchive`, `AdminArchivePost`, `PublicPostText`, public status, `vk_url`, nullable dates |

## Data model

- An archive card is a `reviews` row with `status="archive"` and one `archive_cards` row.
  `release_key` is unique and stable across imports. `source_playlists` is a JSON list of
  the VK playlists that contained the release.
- `published_at` is the historical date, separate from `reviews.updated_at` (the
  operational edit time). It is `NULL` when the export has no usable date; the public
  `newest` sort puts such cards after dated ones and keeps the id as the secondary key.
- `vk_posts` stores each source post once: canonical `https://vk.com/wall<vk_id>` URL, the
  source date, signature, and TipTap body. `archive_card_posts` links a card to every post
  and a post to every card, so one post can describe several releases and one release can
  have several texts.
- Archive reviews store authorial text in `vk_posts`; the reader and admin use the
  linked posts for their text.
- The three archive tables are Postgres-only. `app.tools.migrate_sqlite` copies only the
  tables that existed at SQLite `0006`.

## Dates

- A card with posts uses the latest linked post date.
- When a card has no usable post timestamp, its date comes from the latest valid
  linked VK playlist `update_time` in Unix seconds. The ledger records the date in
  ISO 8601 UTC and the reader displays it as a Moscow calendar date.
- A missing date is allowed, recorded in `date_reason`, and shown as `Undated`.

## Admin and public behavior

- The admin lists `Archive` in the status filter and badge. Opening an archive card shows
  the source posts read-only with their dates, signatures, and VK links; the tech part
  stays editable. The body editor, cover picker, and Telegram publishing controls are
  hidden.
- An archive card does not start a background lookup on open. The importer runs the one
  uyedig lookup per release; a manual `POST /reviews/{id}/lookup` answers 409.
- Publishing, scheduling, and test sending answer 409 before Telegram is called.
- The public reader shows `published` and `archive` cards. A card carries `status`,
  `vk_url`, and a nullable `published_at`; the detail returns `posts` with the date,
  signature, canonical VK URL, and rendered text and entities. A card without text still
  serves its tech part, References, and selected cover.
- The main VK link points to the latest linked post, or to the latest linked playlist
  on a playlist-only card.
- Covers, dossiers, related cards, album playback, and link previews use the same visible
  predicate as the list.

## Importer

`app.tools.import_vk_archive` takes explicit `--posts`, `--playlists`, `--ledger`, and
`--cache` paths (plus optional `--covers-dir`, `--report`, `--database-url`,
`--release-key`, and `--limit`). It is the only writer of archive cards; the admin and the
public reader are read-only for them.

- `--dry-run` (the default) verifies both source hashes, every source decision, every
  TipTap text, the dates, the links, and the conflicts with the target database. It prints
  the expected created and existing cards, plus missing and stale lookup cache entries.
  Original listening links outside the fixed service slots are kept as extra links.
- `--enrich` looks up each release with `artist`, `title`, `year`, and `label`, with
  `artwork_min_size` unset. It runs exactly the shared `ALBUM_LOOKUP_SOURCES` set from
  `app.infra.uyedig` (see [uyedig](../../../../docs/agents/uyedig.md)) and requires
  every one of its 22 adapters to be ready before the first lookup. Adapters outside the
  set — MusicBrainz, YouTube, ListenBrainz, Last.fm, Phonica, Rate Your Music — never run,
  and their configuration does not block the preflight. Start [TRAWL](../../../../docs/agents/local-dev.md#trawl)
  before enrichment for browser-backed requests.
- An explicit ledger part can supply `artist_query`, `title_query`, `year_query`, and
  `label_query`. Missing or null query fields use that part's curated values. The effective
  query drives the uyedig request, cache pin, and identity confirmation, including the
  year used in date notes. Changing the effective query makes the old cache entry stale.
  A singleton with overrides keeps the card's curated identity in its tech part and uses
  the confirmed dossier for tags, links, references, and cover selection.
  Exact `S/T` and `S/T EP` titles use the effective artist name for the lookup.
- A part can also supply `catalog_number_query` to rank editions and `url_query` to
  seed a lookup from a verified HTTPS release page on Bandcamp, Discogs, Beatport,
  Spotify, or Apple Music. Both fields are optional and participate in the lookup
  cache key. The resulting dossier still goes through identity confirmation.
- Two releases run concurrently with up to three lookup attempts per release per run.
  Retries use exponential backoff or a `Retry-After` from the error message, capped at
  60 seconds. A source that asks to wait longer than the scheduled backoff stops the
  release's retries immediately: the source cannot recover before the next attempt, and
  retrying would only hammer its rolling window. Exhausting attempts leaves the release
  queued and frees a slot for the next one. At the end, the command prints the completed
  release count and each pending release and source with its reason. A nonempty queue
  returns exit code 2.
- Cache v5 records the request, uyedig version, and every selected source's outcome
  after each attempt. A source must have a fresh or replayed adapter checkpoint.
  Failed, skipped, and unconfirmed sources keep the release queued. Cache v4 entries
  and entries with a different source set require a fresh lookup.
- With uyedig v0.9.0, `--enrich` saves each successful result or confirmed absence
  in an atomic per-part file next to the main cache, under `<cache filename>.checkpoints/`.
  Restart with the same cache path to reuse the results. Uyedig retries the failed
  and missing sources and refreshes later passes when their inputs change. The importer
  discards unusable checkpoints and clears the file after the full dossier is saved.
- Fully covered v0.8.0, v0.9.0–v0.9.3, and v0.10.0 dossiers remain usable with their original
  version when the request and all 22 sources match. This includes dossiers
  awaiting cover selection. The importer checks cover readability and the
  recorded SHA-256. Incomplete lookups from older versions start fresh with the
  current version. Each `--enrich` pass rechecks cached no-match dossiers against
  the current confirmation rules. A newly confirmed match goes straight to cover
  selection. `--retry-no-match` starts a fresh lookup for releases still unconfirmed.
  `--enrich --refresh --release-key <key>` repeats the lookup even for completed
  dossiers. Use it after a parser correction when a completed dossier used an
  affected page. `--refresh` requires explicit keys.
- Confirm a matching normalized artist and title with compatible edition metadata, or
  use a verified listening link shared by the ledger and the uyedig album result.
  Matching tolerates Latin diacritics and typography. Labels also accept corporate
  suffixes, function words, joint credits, different spacing (`Mambarec` and
  `Mamba Rec`), and Cyrillic spellings transliterated with the slug table. A label equal
  to the artist's own name matches a self-release in both directions. Artist credits accept aliases in
  parentheses, leading articles, and collaborator lists. Titles accept edition
  qualifiers, release-format suffixes, leading articles, one leading alias word,
  series prefixes before a colon, `&` and `and` between title words, and spacing
  in standalone catalog-style titles such as `Whities002` and `Whities 002`.
  The artist's name with a separator in front of a title and a trailing `S/T` marker
  are ignored.
  A found title with exactly one
  trailing year also matches an otherwise identical title of at least two words.
  Explicit remix names must agree when both titles carry them. `Not On Label`,
  `NO LABEL`, and `self-released` are equivalent and display as `self-released`
  in the tech part. A year difference on a confirmed
  identity records a date note in the report instead of a rejection. Keep the curated
  artist and title on the card. Reports identify the conflicting fields and
  suggest verifying a self-titled release when an `S/T` or `S/T EP` query has no
  record identity.
- The cover winner is the unique front-cover candidate with the largest real width ×
  height after EXIF orientation and before normalization; a tie keeps uyedig order. The
  winner is cached locally and stored through `FileCoverStore` as a JPEG up to 2560 px
  with a thumbnail. The archive downloader also accepts octet-stream responses and
  decodes their bytes as images before selection.
- `--enrich --retry-missing-covers` uses current, fully covered cached matches and
  repeats their missing, invalid, or outdated cover selections without opening a
  uyedig lookup. Use `--release-key` or `--limit` to select cards. The report lists
  each failed candidate and its download or decoding error.
- An explicit part can supply `cover_override` with a verified image `url` and a
  `source_url` for the page that identifies it. Both use HTTPS. The importer takes
  this image first, uses the regular front covers when it fails, and reports the
  provenance in the cover table. Editing the override makes its cover selection outdated and keeps its
  existing dossier reusable.
- An explicit part can supply `no_identity`, a non-empty reason why no supported
  catalogue has the release. The part always resolves to `no_match` with that reason,
  even when a cached dossier would match, and stores no dossier. It cannot be combined
  with `url_query`. `--enrich` settles such parts before the source preflight and
  without a uyedig lookup; it only downloads the `cover_override`, which is cached,
  validated, and written like any other cover. Regular cover candidates are ignored.
  `--retry-no-match` skips these parts, and `--retry-missing-covers` repeats a failed
  curated cover. Adding the field or editing its reason requires an `--enrich` pass
  before `--apply`. A complete cached lookup with the same request stays in the entry,
  so removing the field confirms it again without a new lookup; without one, the part
  needs a normal lookup. The report lists these parts under `Curated absences`, apart
  from the lookup conflicts.
- `--apply` requires complete, current lookup outcomes for the selected batch. Before
  writing, it verifies the SHA-256 and readability of all cached cover files locally.
  It writes the review, archive card, source posts, many-to-many links, dossier
  (only on a confirmed match), technology part, and cover in one transaction per release,
  under `pg_try_advisory_lock` on a dedicated connection. Existing `release_key`s are
  skipped. The cache keeps the prepared review and cover ids so a retry can recover
  files owned by the import. Enrich and apply share an exclusive lock per cache path.
- `--update-existing` (only with `--apply`) rewrites selected releases already present
  in the database from the current cache instead of skipping them: the ledger queries,
  tech and auto tech parts, lookup status and error, the historical card fields,
  source post links, the dossier, bundle parts, and covers. One transaction per release
  under the same import lock, and the report lists `Created` and `Updated` separately.
  The slug, the review status, and the body stay untouched; a source VK post whose
  authorial body changed is still a hard error. A confirmed absence drops the dossier
  and cover. Covers keep their deterministic ids, and stored covers the fresh import no
  longer selects are deleted with their files.
- `--remove-release-key <key>` (repeatable) deletes archive cards that left the ledger,
  for example after merging duplicates. It imports nothing and is a dry run unless
  `--apply` is given. Any key that is still in the ledger, or whose review does not have
  the `archive` status, refuses the whole request before the first write; an absent key
  is only reported. Under the import lock, each card is deleted in its own transaction
  with its parts, dossier, cover rows, and post links, and its cover directory is removed
  after the commit. Source posts always stay in `vk_posts`, including those left without
  a card. Pass the `--covers-dir` used for the import. `--enrich`, `--update-existing`,
  `--release-key`, `--limit`, and the retry flags are refused.
- The canonical VK URL is built from the VK id, so the two posts without a source
  `post_url` still open. Author hashtags and verified listening links override uyedig;
  uyedig fills the rest and supplies the references. A card without a match is imported
  with its ledger metadata and no dossier.

## Batch enrichment

Run the tracked package command from `server/` with the original VK exports,
ledger, and shared lookup cache. For an existing run, use its existing runs
directory and set `UYEPRESS_DATA_DIR` to the same location used for uyedig HTTP
responses and rate-limit deadlines.

```sh
uv run python -m app.tools.enrich_vk_archive_batches \
  --posts "$posts" --playlists "$playlists" --ledger "$ledger" \
  --cache "$cache" --runs-dir "$runs"
```

- A new run starts at the beginning of the ledger. The command processes one
  100-card window at a time by default. Change the size with `--window-size`
  and use `--chain` to process multiple windows with `--pause` seconds between
  them (600 by default). These flags affect new windows.
- The command adopts the existing `state.json` and active batch snapshot when
  present. It locks the runs directory and the shared lookup cache. An
  interrupted run resumes the same window and reuses current completed parts.
  Changing the ledger while a tracked snapshot is active requires completing
  that window with the original ledger or starting a separate runs directory.
- Each window keeps its snapshot, log, and Markdown report in the runs
  directory. The report refreshes every 50 processed parts and records ready
  card keys, pending source reasons and response URLs, scheduled retries, and parts the run has
  yet to reach. It preserves the current batch's manual notes.
- Parts waiting on a known cooldown stay queued until their latest source
  deadline. Other parts proceed. The next window includes unresolved parts
  that are ready for a retry. Once all windows have been scanned, rerunning
  works through the remaining queue. A chain stops after a window where the
  queue grows by more than ten parts or where more than half of the unique
  work parts have an unresolved source failure.
- Reports count pending part and source pairs and show the latest recorded
  cooldown per source. A chain stops after saving the current window if a
  pending retry is due later than the next window would start.
- Exit code 0 means the selected windows have no pending parts. Exit code 2
  indicates outstanding work. Operational failures exit 1 without advancing
  the failed window. Use the same arguments after interruptions. Batch
  enrichment writes only the cache and local artifacts. Use the importer's
  `--apply` mode separately with the ready release keys.

## Cards with several releases

The ledger may specify `parts`, an ordered array of one to eight catalog identities with
`artist`, `title`, and optional `year` and `label`. The top-level title and artist describe
the card. A card with one part uses its original cache key. Bundles use cache keys
`<release_key>#p1` through `#p8` and run the same 22-source lookup and cover selection
independently for each part. A card-level VK listening link cannot confirm an individual
part of a bundle.

Apply requires all selected parts to finish with `matched` or `no_match`. Incomplete
source coverage, including `failed` lookups, stays in the enrichment queue. A bundle stores
each part in `archive_release_parts` and commits its parts, posts, and cover rows together.
Only a confirmed part has a dossier. A cover needs a confirmed part or a `no_identity`
part with a `cover_override`. The review's main cover is the
first part's cover, including when that part has none.

The admin detail lists part identity, cover, and match outcome. Part covers are read-only.
The existing editable tech part starts from the card metadata and original VK tags and
links. The admin and public album players are disabled for bundles because the review
does not identify a single playable album.
