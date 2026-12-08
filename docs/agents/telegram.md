# Telegram

Draft. Stage 3 of the review-editor plan completes it.

uyepress publishes posts to Telegram channels from `server/` through an aiogram `Bot`. There is no separate bot process and no update handling: the server only sends and edits messages.

## Token and settings

- The bot token is `UYEPRESS_TELEGRAM__BOT_TOKEN`, typed `SecretStr | None`. Call `.get_secret_value()` only where the `Bot` is constructed in `app.infra`; never log, return, or `repr` the raw value.
- The app starts without a token. Publishing endpoints then answer 503 "Telegram not configured"; `/ready` does not check Telegram.
- Tests use a syntactically valid dummy token, `SecretStr("42:TEST")`, and assert secrets do not leak into `repr(settings)`.

### Credentials (README wording)

`UYEPRESS_TELEGRAM__BOT_TOKEN`:

1. Open [@BotFather](https://t.me/BotFather) in Telegram and send `/newbot`.
2. Enter a display name and a username ending in `bot`.
3. Copy the token BotFather returns (`123456:ABC...`) and set it as `UYEPRESS_TELEGRAM__BOT_TOKEN` in `server/.env`.
4. To rotate a leaked token, send `/revoke` to BotFather, choose the bot, and update the variable.
5. Add the bot to each channel as an administrator with permission to post messages. Use the channel's `chat_id` (`-100…`) or `@username` when adding it in Settings.

Keep `.env` and tokens untracked.

## Rendering rules

- `app.services.render.render_post` is the only source of truth for post text. The client preview and counter use the `POST /render` response; do not reimplement rendering in TypeScript.
- Send `text` plus `entities` (or `caption` plus `caption_entities`). Never set `parse_mode`, so no HTML or Markdown escaping is needed.
- Measure length and entity offsets in UTF-16 code units, as the Bot API does: `len(text.encode("utf-16-le")) // 2`, not `len(text)`.
- Limits: a photo caption is 1024 UTF-16 units; a text message is 4096. Report overflow in `problems[]` instead of truncating.
- Text mode shows the cover via `LinkPreviewOptions(url=cover.public_url, prefer_large_media=True, show_above_text=True)`, so it requires a public cover URL.
- A post's mode (caption or text) cannot change after publication; edits use `edit_message_caption`/`edit_message_media` or `edit_message_text`.
- Map aiogram errors (`TelegramBadRequest`, `TelegramRetryAfter`, `TelegramForbiddenError`) to `ServiceError` subclasses in `app.infra`; the API turns them into problem details (502, 409, 429).

## Tests

- `app.services` depends on a `TelegramGateway` Protocol. Service tests use a `FakeTelegramGateway` that records calls; they never import aiogram.
- `app.infra.telegram` tests construct a real `Bot("42:TEST")` and replace network calls. Either give it a fake `BaseSession` that records requests, or patch the send methods with `AsyncMock`:

  ```python
  @pytest.fixture
  def bot(monkeypatch: pytest.MonkeyPatch) -> Bot:
      instance = Bot("42:TEST")
      monkeypatch.setattr(instance, "send_photo", AsyncMock(return_value=message(1)))
      monkeypatch.setattr(instance, "send_message", AsyncMock(return_value=message(1)))
      monkeypatch.setattr(instance.session, "close", AsyncMock())
      return instance
  ```

  To capture every API method at once, patch `Bot.__call__` with `AsyncMock` and read the method objects from `send.await_args_list[i].args[0]` (for example `.text`, `.caption_entities`, `.disable_notification`).
- Tests never reach `api.telegram.org`; sockets are blocked in pytest.
- Keep a golden render test for a real post (Daniel Crommie — Animosity): expected text, entities, and UTF-16 length.
