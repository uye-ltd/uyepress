# Telegram

uyepress publishes posts to Telegram channels from `server/` through an aiogram `Bot`. There is no separate bot process and no update handling: the server only sends and edits messages. The server-side rules are in the [publishing feature guide](../../server/docs/agents/features/publishing.md).

## Token and settings

- The bot token is `UYEPRESS_TELEGRAM__BOT_TOKEN`, typed `SecretStr | None`. Call `.get_secret_value()` only where the `Bot` is constructed (`open_telegram` in `server/src/app/infra/telegram.py`); never log, return, or `repr` the raw value. Error messages built from aiogram exceptions never include it.
- `UYEPRESS_TELEGRAM__API_BASE_URL` points the bot at another Bot API server through `TelegramAPIServer.from_base`; unset means the official server.
- The app starts without a token: `open_telegram` yields `None`, sending endpoints and `POST /channels/{id}/check` answer 503 (`TelegramNotConfiguredError`), rendering still works, and `/ready` does not check Telegram. Creating the `Bot` makes no request.
- Tests use the dummy token `42:TEST` (bot ID 42).
- Step-by-step credential instructions (BotFather, channel admin rights, finding a `chat_id`) are in the [server README](../../server/README.md#credentials).

## Post body contract

The client's TipTap editor and the server share this ProseMirror JSON shape; `server/src/app/services/body.py` validates it with Pydantic on `PATCH /reviews/{id}` and on every render, and an unknown node or mark type answers 422.

- `{"type": "doc", "content": [Block, ...]}`.
- Block: `{"type": "paragraph", "content"?: [Inline, ...]}` or `{"type": "blockquote", "content": [paragraph, ...]}`.
- Inline: `{"type": "text", "text": str, "marks"?: [Mark, ...]}` or `{"type": "hardBreak", "marks"?: [...]}`.
- Mark types: `bold`, `italic`, `underline`, `strike`, `code`, `spoiler`, and `link` with `attrs.href`. Other attributes (`target`, `rel`, `class`) are ignored.

## Rendering rules

- `app.services.render.render_post` is the only source of truth for post text. The client preview and counter use `POST /api/v1/render` (unsaved values) or `GET /api/v1/reviews/{id}/render`; do not reimplement rendering in TypeScript.
- Body: non-blank paragraphs joined by `\n\n`; blank paragraphs (no visible text) render as nothing; `hardBreak` is `\n`; a blockquote's non-blank paragraphs are joined by `\n` and covered by one `blockquote` entity.
- Marks become entities named as Telegram `MessageEntity` types: `bold`, `italic`, `underline`, `strikethrough` (from `strike`), `spoiler`, `code`, `text_link` (with `url`). Adjacent text runs with the same mark (a link with the same `href`) merge into one entity; nested marks give nested entities. Entities are sorted by offset, outer first.
- Tech part, after the body, each section separated by `\n\n` and skipped with its separator when empty:
  1. `Artist`, `Album, Year` (`, Year` omitted without a year), `(Label)` (omitted without a label), joined by `\n` under one `code` entity;
  2. hashtags `#a #b`;
  3. enabled link slots with a URL, labeled `apple // spotify // yandex // youtube // bandcamp`, each label a `text_link`. The author's enabled extra sources (`extra_links`: name and URL) follow the fixed ones with the same separator (`apple // bandcamp // <name>`), each name a `text_link`; extras alone make the section. Last comes the site link `uyepress`, a `text_link` to `${UYEPRESS_PUBLIC_BASE_URL}/reviews/<slug>` (`apple // <name> // uyepress`); it alone makes the section too. The server adds it to every stored render, publish, test send, scheduled send, and post update, and to `POST /api/v1/render` when the request carries `review_id`; it is left out while the base URL host is loopback (`localhost`, `127.0.0.1`), which Telegram cannot open. The slug is fixed once the review is published, so edited posts keep the same link.
- Surrounding whitespace of the whole text is stripped and entities are clipped to it.
- Length and entity offsets count UTF-16 code units, as the Bot API does: `len(text.encode("utf-16-le")) // 2` (an emoji outside the BMP counts 2).
- A post may consist entirely of the tech part. The `empty_body` problem applies when the full rendered text is empty.
- Limits: a photo caption is 1024; a text message is 4096. `problems[]` reports `too_long`, `empty_body`, `no_cover`, and `no_public_cover_url` (text mode needs a cover with a public URL); rendering never raises for them, and any problem blocks publish, schedule, test send, and update.

## Sending

- Send `text` plus `entities` (or `caption` plus `caption_entities`). Never set `parse_mode`, so no HTML or Markdown escaping is needed.
- Caption mode: `send_photo(FSInputFile(cover), caption, caption_entities, disable_notification=silent)`.
- Text mode: `send_message(text, entities, link_preview_options=LinkPreviewOptions(url=cover.public_url, prefer_large_media=True, show_above_text=True))`.
- Updates: `edit_message_caption`, or `edit_message_media(InputMediaPhoto(...))` when the review's cover differs from the published one; `edit_message_text` in text mode. "message is not modified" counts as success. A post's mode cannot change after publication (409).
- Numeric chat IDs are sent as integers, `@username` as is. Message links: `https://t.me/<username>/<id>` for `@username` chats, `https://t.me/c/<id without -100>/<id>` for `-100…` chats.
- `app.infra.telegram.translate_errors` maps aiogram errors to service errors:

  | aiogram | Service error | HTTP |
  | --- | --- | --- |
  | `TelegramRetryAfter` | `TelegramRateLimitError` (`retry_after`) | 429 with `Retry-After` |
  | `TelegramForbiddenError` | `ChannelAccessError` | 409 |
  | `TelegramBadRequest`, `TelegramUnauthorizedError`, other `TelegramAPIError` | `TelegramRequestError` | 502 |
  | `TelegramNetworkError`, `TelegramServerError` | `TelegramUnavailableError` | 502 |

- The channel check calls `get_chat` and `get_chat_member(bot.id)`: a channel needs the creator or an administrator with `can_post_messages`; a group needs a creator, administrator, member, or restricted member with `can_send_messages`; a private chat passes once `get_chat` succeeds.

## Tests

- `app.services` depends on the `TelegramGateway` Protocol (`server/src/app/services/telegram.py`) and never imports aiogram (import-linter enforces it). Service and API tests use `FakeTelegramGateway` from `server/tests/fakes.py`; the `app` fixture passes it as `create_app(telegram_gateway=...)`.
- `server/tests/infra/test_telegram.py` constructs a real `Bot("42:TEST")` with a `FakeSession` (a `BaseSession` subclass) that records each `TelegramMethod` and answers with canned Bot API JSON through `check_response`, so error mapping runs on real aiogram exceptions.
- Tests never reach `api.telegram.org`; sockets are blocked in pytest.
- `server/tests/services/test_render.py` keeps the golden render of a real post (Daniel Crommie — Animosity): exact text, entities, and UTF-16 length.
