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
  deadwax lookup per release; a manual `POST /reviews/{id}/lookup` answers 409.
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
- `--enrich` runs one deadwax lookup per confirmed `release_key` with `artist`, `title`,
  `year`, and `label`, through the existing adapter with `artwork_min_size` unset. It caches
  the request, the full result, the deadwax version, the status (`matched`, `no_match`, or
  `failed`), and the winning cover with its SHA-256. Two lookups run at a time; temporary errors are retried
  with exponential backoff, or with a `Retry-After` found in the error message. The
  importer selects all deadwax adapters applicable to albums except Last.fm and verifies
  their configuration before lookup. Start [TRAWL](../../../../docs/agents/local-dev.md#trawl)
  before enrichment. Deadwax uses it when an adapter needs browser-backed access.
  An adapter reporting an absent record is a completed search. Failed, blocked,
  rate-limited, timed-out, or skipped adapters leave their release incomplete even when
  another adapter found a match. After three attempts, save the incomplete result and
  stop after the current batch. Re-running resumes unfinished releases and reuses the
  completed entries. `--retry-no-match` also rechecks earlier completed searches with
  no confirmed match.
- Confirm a matching normalized artist and title with compatible edition metadata, or
  use a verified listening link shared by the ledger and the deadwax album result.
  Keep the curated artist and title on the card. Record unconfirmed editions in the
  import report for review.
- The cover winner is the unique front-cover candidate with the largest real width ×
  height after EXIF orientation and before normalization; a tie keeps deadwax order. The
  winner is cached locally and stored through `FileCoverStore` as a JPEG up to 2560 px
  with a thumbnail.
- `--apply` requires a cached lookup outcome for every selected release that is not already
  loaded and rejects the whole batch before writing if a release has incomplete source
  coverage. It writes the review, archive card, source posts, many-to-many links, dossier
  (only on a confirmed match), technology part, and cover in one transaction per release,
  under `pg_try_advisory_lock` on a dedicated connection. Apply reads and verifies the
  cached cover files locally. Existing `release_key`s are skipped. The cache keeps the
  prepared review and cover ids so a retry can recover files owned by the import.
- The canonical VK URL is built from the VK id, so the two posts without a source
  `post_url` still open. Author hashtags and verified listening links override deadwax;
  deadwax fills the rest and supplies the references. A card without a match is imported
  with its ledger metadata and no dossier.
