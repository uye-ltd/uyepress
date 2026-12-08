# Local services and packaging

Run installers and packaging scripts from the repository root.

| Service | LaunchAgent               | Port | Installer                                |
| ------- | ------------------------- | ---- | ---------------------------------------- |
| FastAPI | `dev.uyepress.local`      | 8010 | `./scripts/install-launch-agent.sh`      |
| Vite    | `dev.uyepress.vite.local` | 8011 | `./scripts/install-vite-launch-agent.sh` |

- Ports 8000–8002 belong to mixtable on the same machine. Never start uyepress there.
- Find agents with `launchctl list | rg -F -e dev.uyepress.local -e dev.uyepress.vite.local`. Install missing agents and avoid starting a second server on an occupied port.
- Restart with `launchctl kickstart -k "gui/$(id -u)/<label>"`. Restart FastAPI after backend changes or after editing `server/.env`. Vite normally stays running.
- FastAPI must keep running (`KeepAlive`, `RunAtLoad`): the scheduler publishes delayed posts from inside the server process.
- Logs are in `~/Library/Logs/Uyepress/` (`server.log`, `server-error.log`, `vite.log`, `vite-error.log`). Data is in `~/Library/Application Support/Uyepress/`.
- When a sandbox blocks loopback probes, LaunchAgents, or the uv cache, rerun with elevated permissions.

## Settings and secrets

The FastAPI agent runs in `server/`, so the server reads `server/.env` (`UYEPRESS_*`, nested fields with `__`). Put secrets such as `UYEPRESS_TELEGRAM__BOT_TOKEN` and `UYEPRESS_DEADWAX__*` keys there; the installer does not copy them into the plist. Non-secret `UYEPRESS_*` and `APP_*` variables exported while running the installer are persisted in the agent environment, for example `UYEPRESS_SCHEDULER__INTERVAL_SECONDS=10 ./scripts/install-launch-agent.sh`.

## Readiness

```sh
for endpoint in 8010/live 8010/ 8011/; do
  curl --noproxy '*' --fail --silent --show-error --output /dev/null \
    --write-out '%{http_code}
' "http://127.0.0.1:$endpoint" || exit 1
done
```

## Packaging

- `./scripts/sync-frontend.sh` builds React and replaces stale assets in the ignored `server/src/app/frontend/`. FastAPI serves `/config.js` from `APP_*` values.
- For a wheel, run `./scripts/build-wheel.sh`, which syncs assets before `uv build` in `server/`.
