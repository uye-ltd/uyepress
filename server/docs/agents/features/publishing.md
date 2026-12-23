# Rendering, channels, and publishing

Read alongside the layer guides and the [Telegram guide](../../../../docs/agents/telegram.md) (body contract, rendering rules, Bot API calls) when changing rendering, channels, publishing, or the scheduler.

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/body.py` | Pydantic models of the post body and `parse_body` (422 on unknown nodes or marks) |
| `src/app/services/render.py` | `render_post`, `RenderedPost`, `Entity`, `Problem`, `PostMode`, and `utf16_length` |
| `src/app/services/telegram.py` | The `TelegramGateway` port, `ChatAccess`, and the Telegram service errors |
| `src/app/services/publications.py` | `Channel`, `Publication`, the `ChannelRepository` and `PublicationRepository` ports, and `message_url` |
| `src/app/services/channels.py` | `ChannelService`: channel CRUD and the rights check |
| `src/app/services/publishing.py` | `PublishingService`: preview, render, publish, test send, update, schedule, the due scan, and `PublishBlockedError` |
| `src/app/infra/telegram.py` | `AiogramTelegramGateway`, `translate_errors`, and `open_telegram` |
| `src/app/infra/scheduler.py` | `Scheduler`, the lifespan loop |
| `src/app/api/v1/render.py`, `publishing.py`, `channels.py` | Routes |

`ReviewUnitOfWork` also exposes `channels` and `publications`; `SqlReviewRepository.get` reads the review's current channel publication (with its channel's title and chat ID) into `Review.publication`, which `save` ignores.

## Site link

`PublishingService(site_url=...)` appends the review's public page as the last link of every rendered post (`render_post(..., site_url)`); `POST /render` adds it only when the request names `review_id`. It is off while `UYEPRESS_PUBLIC_BASE_URL` is a loopback host. See the [public reader guide](reader.md#telegram-site-link).

## Publications

- A review has at most one `kind="channel"` publication that matters, its latest: scheduled (`scheduled_at`, no `published_at`), missed (`error` set), or sent (`message_id`, `published_at`, `cover_id`, later `edited_at`). Test sends add `kind="test"` rows and never change the review.
- Status flow: `draft` → `scheduled` (schedule) → `published` (scheduler or publish now) or `missed` (too late or failed). `missed` → `published` (publish now, which reuses the row and clears `error`) or `scheduled` (reschedule). `scheduled`/`missed` → `draft` (unschedule deletes the unsent row). `published` stays published; edits go through `update-post`.
- Publish, schedule, test send, and update first render the review and refuse with `PublishBlockedError` (422, `errors` lists `{code, message}`) when there is any problem. Publish refuses a published review (409). Update refuses an unpublished review, a deleted channel, and a changed post mode (409). Schedule needs an aware time in the future (422) and a configured bot (503).
- A published review stays editable; the UI compares `updated_at` with `publication.published_at`/`edited_at` to offer "Update post".

## Scheduler and the double-send guard

- `open_container()` runs `PublishingService.recover_publications()` and then starts `Scheduler` (`scheduler.interval_seconds`, default 30 s), which calls `run_due()` immediately and after each interval on a task with a fresh context; shutdown cancels and awaits it. `Scheduler.run_once()` logs each outcome and logs, not raises, a failed scan.
- `run_due()` lists unclaimed channel publications of `scheduled` reviews with `scheduled_at <= now`. One later than `missed_grace_minutes` (strictly greater) is marked `missed` with a message; the others are sent.
- Guard: before sending, `PublicationRepository.claim` runs `UPDATE publications SET claimed_at=now WHERE id=? AND claimed_at IS NULL AND published_at IS NULL` and commits; only the caller whose update changed a row sends. In the process, an `asyncio.Lock` in `PublishingService` also serializes every send and status change, so a request and the scheduler never interleave. A claimed publication of a still-scheduled review left by a crash is marked `missed` on startup ("Interrupted while sending; check the channel before publishing again") instead of being re-sent.
- Any failure of a scheduled send (Telegram error, missing bot or channel, render problems) marks the review `missed` with the message in `publication.error`; the author publishes now or reschedules.
- A post that was sent but could not be recorded is logged as `sent_post_not_recorded` (with `review_id` and `message_id`) and never re-sent: the scheduler marks the review `missed` with the same "Interrupted while sending" message, and publish now answers 409 with it, also marking a still-scheduled review `missed`.
- When marking `missed` fails as well, `PublishingService` keeps the publication in memory and the next `run_due()` retries it before the scan, skipping it in the scan until it succeeds. `recover_publications()` stays startup-only, because another process may be sending a claimed publication. Marking applies only while the review is still scheduled and its publication has the same ID and `claimed_at`, so a rescheduled post, or one another process claimed, is left alone.
- One publication's failure never stops the scan. If a claim fails without being stored, the next scan sends the post.

## Tests

- Service tests (`tests/services/test_render.py`, `test_publishing.py`, `test_channels.py`) use `FakeTelegramGateway`, `FakeClock`, and the in-memory unit of work in `tests/fakes.py`.
- `tests/infra/test_telegram.py` drives aiogram through a fake `BaseSession`; `tests/infra/test_scheduler.py` covers the loop and two `PublishingService`s racing on one database; `tests/infra/test_repositories.py` covers `due`, `claim`, and `interrupted`.
- `tests/api/test_publishing.py` covers the routes, problem types, `Retry-After`, and the 503 without a token.
