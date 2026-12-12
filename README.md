# uyepress

A local, single-user editor of music reviews for Telegram. Enter an artist and an album; uyepress collects a reference dossier with [deadwax](https://github.com/rwrotson/deadwax) and builds the technical part of the post (artist, album, year, label, genre hashtags, streaming links, cover). Write the review in an editor limited to Telegram formatting, watch the live preview and character counter, and publish to your channels through a bot: now, silently, scheduled, or as a test.

## Layout

```
server/   FastAPI app (package `app`, distribution `uyepress`): Postgres, deadwax lookup, Telegram publishing, scheduler
client/   React + Vite editor (Feature-Sliced Design), served by nginx in its own image
scripts/  LaunchAgent installers
compose.yaml  nginx client and API server containers
docs/     agent guides (docs/agents/)
```

FastAPI listens on `127.0.0.1:8010`; the Vite dev server on `127.0.0.1:8011` proxies `/api` to it.

## Quick start

Install macOS command-line tools, [mise](https://mise.jdx.dev/), and [uv](https://docs.astral.sh/uv/). Use mise to install the Node and pnpm versions pinned in `client/mise.toml`. The server requires Python 3.14 or newer. From the repository root, run:

```sh
cd server && uv sync --all-groups && cd ..
cd client && mise install && mise exec -- pnpm install --frozen-lockfile && cd ..
./scripts/install-launch-agent.sh
./scripts/install-vite-launch-agent.sh
open http://127.0.0.1:8011/
```

The LaunchAgents start both services at login. FastAPI serves only the API on port 8010. Vite serves the development frontend on port 8011. See the [local runbook](docs/agents/local-dev.md) for restart commands.

## Containers

```sh
docker compose up --build -d   # http://127.0.0.1:8012
```

The nginx client image serves the frontend and proxies the API to the server image (`API_UPSTREAM`, default `http://server:8010`); secrets come from `server/.env` at run time and data lives in the `uyepress-data` volume. In production the client container sits behind the infra-edge gateway (TLS, rate limits, security headers), which proxies to `127.0.0.1:8012`. See the [local runbook](docs/agents/local-dev.md#containers).

## Writing and publishing

Create a review with an artist and album. When the lookup finishes, the review header shows the selected cover with a record peeking out. Click it to open the cover viewer: page through the candidates, see their source, resolution, and format, zoom, tick **Use this cover**, or upload an image (button or drop). The **Preview** tab and the editor counter show the rendered Telegram post and its length. **Publish** sends it now or later, **Test send** keeps the review in its existing state, and **Update post** applies edits to the published message.

## Credentials

Set the Telegram bot token and optional deadwax API keys in `server/.env`; the [server README](server/README.md#credentials) has step-by-step instructions. The app starts without them; publishing then answers 503.

## Listening

The player beside the post preview plays the albums linked in the technical part. Bandcamp needs nothing. Spotify needs Premium, the Spotify client ID and secret in `server/.env`, and the redirect URIs `http://127.0.0.1:8011/` (and `http://127.0.0.1:8012/` for the containers) in the Spotify app. Open the app by `127.0.0.1`, not `localhost`. See [Listening to albums](server/README.md#listening-to-albums).

## Channels

Add the bot to each channel as an administrator with the "Post messages" right, then open **Settings** and register the channel with its `@username` or numeric `-100…` chat ID and press "Check". See [Credentials](server/README.md#credentials).

## License

[MIT](LICENSE)
