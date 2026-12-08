# Reviews, dossiers, tech parts, and covers

Read alongside the layer guides when changing reviews, reference lookups, the tech part, or covers. The deadwax boundary is in the [deadwax guide](../../../../docs/agents/deadwax.md).

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/reviews.py` | `Review`, `ReviewSummary`, `ReviewChanges` (`UNSET` marks omitted fields), the `ReviewRepository`, `ReviewUnitOfWork`, `JobQueue`, and `Clock` ports, and `ReviewService` with every use case |
| `src/app/services/techpart.py` | `TechPart`, `LinkSlot`, and the pure rules below |
| `src/app/services/lookup.py` | `LookupResult` with its candidates, `TagSuggestion`, `StoredDossier`, and the `ReferenceLookup` and `DossierRepository` ports |
| `src/app/services/covers.py` | `Cover`, `StoredImage`, `InvalidImageError`, and the `CoverRepository`, `CoverStore`, and `CoverDownloader` ports |
| `src/app/infra/repositories.py` | SQLite repositories and `SqlReviewUnitOfWork` |
| `src/app/infra/deadwax.py` | `DeadwaxLookup` and the `Dossier` → `LookupResult` mapping |
| `src/app/infra/jobs.py` | `JobRunner` |
| `src/app/infra/covers.py` | `FileCoverStore` (Pillow) |
| `src/app/api/v1/reviews.py`, `src/app/api/v1/covers.py`, `src/app/api/v1/schemas.py` | Routes and wire schemas |

## Lookup lifecycle

- `create` stores a draft with `lookup_status="pending"` and a tech part built from the query, then submits the job. `refresh_lookup` does the same for an existing review and answers 409 while a lookup is pending or running.
- `run_lookup` marks the review `running` and commits, calls `ReferenceLookup` outside any transaction, then in a new transaction stores the dossier with its tag suggestions, merges the tech part, and marks it `done`. A failure marks it `failed` with the message and re-raises so the job runner logs it. A review deleted meanwhile is skipped.
- On startup, `recover_lookups` marks reviews left `running` by a stopped process as `failed` ("Interrupted by a restart; run the lookup again"), because the run may have been cut off anywhere, and re-submits `pending` ones, which never started.
- `_collect_covers` receives `LookupResult.cover_candidates`; deadwax v0.3.0 offers none. Stage 5 downloads them through `CoverDownloader`.

## Tech part rules

- `artist`, `title`: dossier identity, falling back to the query. `year`: the first four digits of the identity date. `label`: the first identity label.
- Tags: deadwax tags of kind `genre`, `secondary_genre`, or `style` (tags with a `context_url` describe an episode, not the album, and are dropped in infra). Rank by weight (none counts as 0), then distinct sources, then kind in that order, then name; keep the first tag per hashtag. The top 4 are selected; all ranked tags are stored as suggestions.
- Hashtag normalization: lowercase, runs of whitespace and hyphens become `_`, characters other than letters, digits, and `_` are dropped, repeated `_` collapse, and edge `_` are stripped (`Dungeon Synth` → `dungeon_synth`, `Drum & Bass` → `drum_bass`). Empty results are dropped.
- Links: always five slots in the order `apple, spotify, yandex, youtube, bandcamp`. Only `target="album"` links fill a slot; the slot's deadwax services in preference order are `apple_music`, `itunes_store`; `spotify`; `yandex`, `yandex_music`; `youtube_music`, `youtube`; `bandcamp`; ties go to the link with more sources. Slots start `enabled`; an empty slot stays empty and rendering skips it.
- Merge on every completed lookup: each scalar field, the tag list, and each link slot takes the new dossier value only if the current value equals the previous dossier value (`tech_auto`, or the query-derived tech part before the first lookup). Anything the author changed is kept.
- `reset_tech_field` copies one field (`links` resets all slots) from `tech_auto`; 409 before any lookup.
- `PATCH` normalizes an edited tech part: trimmed text, tags as hashtags without duplicates, links reordered to the slot order; links that do not name each service exactly once answer 422.

## Covers

- `FileCoverStore` verifies and decodes the upload (at most 50 MB), applies EXIF orientation, flattens transparency onto white, rejects an aspect ratio over 20, scales the long side to at most 2560 px, and writes an RGB JPEG of at most 10 MB plus a 320 px thumbnail as `covers/<review_id>/<cover_id>.jpg` and `_thumb.jpg`. Pillow work runs in a worker thread.
- An upload becomes the selected cover when the review has none; `PATCH cover_id` selects another of the review's covers or clears it. Deleting a review removes its cover directory.
- `GET /api/v1/covers/{id}/image` and `/thumbnail` serve the files with `Cache-Control: public, max-age=31536000, immutable`: a cover ID always names the same file.

## Tests

- Service tests use the fakes in `tests/fakes.py` (`FakeLookup`, `FakeJobQueue`, `FakeClock`, `FakeCoverStore`, and an in-memory unit of work).
- Repositories, the cover store, the job runner, and the deadwax adapter are tested in `tests/infra/`; the deadwax test uses `httpx.MockTransport` with the iTunes source only.
- The `app` fixture passes a `FakeLookup` as `reference_lookup`; API tests wait for background lookups with `client.portal.call(container.jobs.join)`.
