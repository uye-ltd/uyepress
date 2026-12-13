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
- The author's `reviews.body` is the first source text, so the existing editor and render
  paths keep working; the full set of texts comes from `vk_posts`.
- The three archive tables are Postgres-only. `app.tools.migrate_sqlite` copies only the
  tables that existed at SQLite `0006`.

## Dates

- A card with posts uses the latest linked post date.
- A playlist-only card uses the latest valid linked playlist `updated_at`.
- ISO 8601 with a timezone and Unix seconds are accepted; times are stored in UTC and
  rendered as Moscow calendar dates.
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
- Covers, dossiers, related cards, album playback, and link previews use the same visible
  predicate as the list.
