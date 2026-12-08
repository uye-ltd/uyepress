# uyepress

A local, single-user editor of music reviews for Telegram. Enter an artist and an album; uyepress collects a reference dossier with [deadwax](https://github.com/rwrotson/deadwax) and builds the technical part of the post (artist, album, year, label, genre hashtags, streaming links, cover). Write the review in an editor limited to Telegram formatting, watch the live preview and character counter, and publish to your channels through a bot: now, silently, scheduled, or as a test.

## Layout

```
server/   FastAPI app (package `app`, distribution `uyepress`): SQLite, deadwax lookup, Telegram publishing, scheduler
client/   React + Vite editor (Feature-Sliced Design), served by FastAPI in the packaged build
scripts/  LaunchAgent installers, frontend sync, wheel build
docs/     agent guides (docs/agents/)
```

FastAPI listens on `127.0.0.1:8010`; the Vite dev server on `127.0.0.1:8011` proxies `/api` to it.

## Quick start

TODO: requirements (mise, uv, pnpm) and first-time setup.

```sh
cd server && uv sync --all-groups && cd ..
cd client && mise install && mise exec -- pnpm install --frozen-lockfile && cd ..
./scripts/install-launch-agent.sh
./scripts/install-vite-launch-agent.sh
open http://127.0.0.1:8011/
```

## Credentials

Set the Telegram bot token and optional deadwax API keys in `server/.env`; the [server README](server/README.md#credentials) has step-by-step instructions. The app starts without them; publishing then answers 503.

## Channels

Add the bot to each channel as an administrator with the "Post messages" right, then register the channel with its `@username` or numeric `-100…` chat ID and press "Check". See [Credentials](server/README.md#credentials).

## License

[MIT](LICENSE)
