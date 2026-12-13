# Reviews, dossiers, tech parts, and covers

Read alongside the layer guides when changing reviews, reference lookups, the tech part, or covers. The deadwax boundary is in the [deadwax guide](../../../../docs/agents/deadwax.md).

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/reviews.py` | `Review`, `ArchiveMetadata`, `ArchivePost`, `ReviewSummary`, `ReviewChanges` (`UNSET` marks omitted fields), the `ReviewRepository`, `ReviewUnitOfWork`, and `JobQueue` ports, and `ReviewService` with every use case |
| `src/app/services/techpart.py` | `TechPart`, `LinkSlot`, `ExtraLink`, and the pure rules below |
| `src/app/services/lookup.py` | `LookupResult` with its candidates, `TagSuggestion`, `StoredDossier`, and the `ReferenceLookup` and `DossierRepository` ports |
| `src/app/services/covers.py` | `Cover`, `StoredImage`, `InvalidImageError`, and the `CoverRepository`, `CoverStore`, and `CoverDownloader` ports |
| `src/app/infra/repositories.py` | SQLAlchemy repositories and `SqlReviewUnitOfWork` |
| `src/app/infra/deadwax.py` | `DeadwaxLookup` and the `Dossier` → `LookupResult` mapping |
| `src/app/infra/jobs.py` | `JobRunner` |
| `src/app/services/cover_collection.py` | `CoverCollector`: downloads lookup candidates, `pick_candidates`, `best_cover` |
| `src/app/infra/covers.py` | `FileCoverStore` (Pillow) |
| `src/app/infra/cover_downloader.py` | `HttpCoverDownloader` over one shared `httpx.AsyncClient` per lifespan |
| `src/app/api/v1/reviews.py`, `src/app/api/v1/covers.py`, `src/app/api/v1/schemas.py` | Routes and wire schemas |

## Lookup lifecycle

- `create` stores a draft with `lookup_status="pending"` and a tech part built from the query, then submits the job. `refresh_lookup` does the same for an existing review and answers 409 while a lookup is pending or running, and 409 for an archive card, whose lookup is run by the importer.
- `create` also takes an optional `year` and `label`, stored as `year_query` and `label_query` and not exposed in responses. Every lookup of the review passes them to `ReferenceLookup`.
- `run_lookup` marks the review `running` and commits, calls `ReferenceLookup` outside any transaction, then in a new transaction stores the dossier with its tag suggestions, merges the tech part, and marks it `done`. A failure marks it `failed` with the message and re-raises so the job runner logs it. A review deleted meanwhile is skipped.
- On startup, `recover_lookups` marks reviews left `running` by a stopped process as `failed` ("Interrupted by a restart; run the lookup again"), because the run may have been cut off anywhere, and re-submits `pending` ones, which never started.
- `run_lookup` calls the `CoverCollection` port outside the dossier transaction. The review stays `running` until collection finishes, then the service rereads the review and commits the dossier and merged tech part as `done`. A cover collection failure is logged and the dossier is still saved.

## Tech part rules

- `artist`, `title`: dossier identity, falling back to the query. A compilation artist (`Various Artists`, `Various`, `VA`, `V.A.`, `V/A`, ignoring case) is always shown as `VA`; the stored query and the lookup are unchanged. `year`: the first four digits of the identity date. `label`: the first identity label. The `year_query` and `label_query` hints override both; a found label equal to the hint ignoring case supplies the spelling.
- Tags: deadwax tags of kind `genre`, `secondary_genre`, or `style` (tags with a `context_url` describe an episode, not the album, and are dropped in infra). A name joined with `/` is split into separate tags (`Funk / Soul` → `funk`, `soul`). Rank by weight (none counts as 0), then distinct sources, then kind in that order, then name; keep the first tag per hashtag. The top 4 are selected; all ranked tags are stored as suggestions.
- Hashtag normalization: lowercase, runs of whitespace and hyphens become `_`, characters other than letters, digits, and `_` are dropped, repeated `_` collapse, and edge `_` are stripped (`Dungeon Synth` → `dungeon_synth`, `Drum & Bass` → `drum_bass`). Empty results are dropped.
- Links: always five slots in the order `apple, spotify, yandex, youtube, bandcamp`. Only `target="album"` links fill a slot; the slot's deadwax services in preference order are `apple_music`, `itunes_store`; `spotify`; `yandex`, `yandex_music`; `youtube_music`, `youtube`; `bandcamp`; ties go to the link with more sources. Slots start `enabled`; an empty slot stays empty and rendering skips it.
- Extra sources: `TechPart.extra_links` holds author-added `ExtraLink(name, url, enabled)` entries rendered after the fixed links. They are stored in the tech JSON (no migration; a missing key reads as none), never created by the dossier, and left alone by merge and by `reset_tech_field` (`links` resets only the five slots). `PATCH` validates them (422): name trimmed, 1-40 characters, no control characters, no `//`; URL trimmed, http/https with a host, at most 2048 characters; at most 10; names unique case-insensitively, also against the fixed service names. The wire field defaults to `[]`, so a `PATCH` tech part that omits it clears the extras, as an omitted `tags` or `label` does.
- Merge on every completed lookup: each scalar field, the tag list, and each link slot takes the new dossier value only if the current value equals the previous dossier value (`tech_auto`, or the query-derived tech part before the first lookup). Anything the author changed is kept.
- `reset_tech_field` copies one field (`links` resets all slots) from `tech_auto`; 409 before any lookup.
- `PATCH` normalizes an edited tech part: trimmed text, tags as hashtags without duplicates, links reordered to the slot order; links that do not name each service exactly once answer 422.

## Covers

- Deadwax candidates: `CoverCollector` skips URLs already stored for the review (`public_url`), keeps at most `UYEPRESS_COVERS__MAX_CANDIDATES` deadwax covers per review in total, and picks candidates round-robin across sources (first of each source, then second of each, and so on), keeping deadwax's order. It downloads three at a time through `HttpCoverDownloader` (follows redirects, 30 s timeout, 25 MB streamed limit, `image/*` only, User-Agent `uyepress/0.1`), stores each through `CoverStore` as `origin=deadwax` with the real size measured after normalization, and `position` after the existing covers in candidate order. Download or decode failures are logged and skipped.
- `public_url` is the original candidate URL, not a redirect target: Cover Art Archive answers with a mirror on archive.org that may be short-lived, while the `coverartarchive.org` URL is stable and is what Telegram link previews follow.
- Auto-select: when the review has no selected cover and no uploaded cover, the best new cover is selected: square-ish (sides within 5%) first, then shorter side at least `UYEPRESS_COVERS__MIN_SIZE`, then candidate order (`best_cover`). An existing selection or an upload is never overridden.

- `FileCoverStore` verifies and decodes the upload (at most 50 MB), applies EXIF orientation, flattens transparency onto white, rejects an aspect ratio over 20, scales the long side to at most 2560 px, and writes an RGB JPEG of at most 10 MB plus a 320 px thumbnail as `covers/<review_id>/<cover_id>.jpg` and `_thumb.jpg`. Pillow work runs in a worker thread. The detected format before conversion (`JPEG`, `PNG`, `WEBP`, ...) is kept as `source_format` on the cover (NULL for rows that predate it).
- An upload becomes the selected cover when the review has none; `PATCH cover_id` selects another of the review's covers or clears it. Deleting a review removes its cover directory.
- `GET /api/v1/covers/{id}/image` and `/thumbnail` serve the files with `Cache-Control: private, max-age=31536000, immutable`: a cover ID always names the same file. Public copies of selected covers of published and archive reviews are in the [public reader guide](reader.md).
- Each review has a unique `slug` from its artist and title, regenerated until publication; archive slugs are fixed at import. Rules are in the [public reader guide](reader.md#slugs).

## Tests

- Service tests use the fakes in `tests/fakes.py` (`FakeLookup`, `FakeJobQueue`, `FakeClock`, `FakeCoverStore`, and an in-memory unit of work).
- Repositories, the cover store, the job runner, and the deadwax adapter are tested in `tests/infra/`; the deadwax test uses `httpx.MockTransport` with the iTunes source only.
- The `app` fixture passes a `FakeLookup` as `reference_lookup`; API tests wait for background lookups with `client.portal.call(container.jobs.join)`.
