# Local services and containers

Run installers and `docker compose` from the repository root.

| Service | LaunchAgent               | Port | Installer                                |
| ------- | ------------------------- | ---- | ---------------------------------------- |
| FastAPI | `dev.uyepress.local`      | 8010 | `./scripts/install-launch-agent.sh`      |
| Vite    | `dev.uyepress.vite.local` | 8011 | `./scripts/install-vite-launch-agent.sh` |

- Ports 8000–8002 belong to mixtable on the same machine. Never start uyepress there. The compose stack publishes only `127.0.0.1:8012`; never bind 8010 or 8011 from a container.
- Find agents with `launchctl list | rg -F -e dev.uyepress.local -e dev.uyepress.vite.local`. Install missing agents and avoid starting a second server on an occupied port.
- Restart with `launchctl kickstart -k "gui/$(id -u)/<label>"`. Restart FastAPI after backend changes or after editing `server/.env`. Vite normally stays running.
- FastAPI must keep running (`KeepAlive`, `RunAtLoad`): the scheduler publishes delayed posts from inside the server process.
- Logs are in `~/Library/Logs/Uyepress/` (`server.log`, `server-error.log`, `vite.log`, `vite-error.log`). Data is in `~/Library/Application Support/Uyepress/`.
- When a sandbox blocks loopback probes, LaunchAgents, or the uv cache, rerun with elevated permissions.

## Settings and secrets

The FastAPI agent runs in `server/`, so the server reads `server/.env` (`UYEPRESS_*`, nested fields with `__`). Put secrets such as `UYEPRESS_TELEGRAM__BOT_TOKEN` and `UYEPRESS_DEADWAX__*` keys there; the installer does not copy them into the plist. Non-secret `UYEPRESS_*` and `APP_*` variables exported while running the installer are persisted in the agent environment, for example `UYEPRESS_SCHEDULER__INTERVAL_SECONDS=10 ./scripts/install-launch-agent.sh`.

## Readiness

```sh
for endpoint in 8010/live 8011/; do
  curl --noproxy '*' --fail --silent --show-error --output /dev/null \
    --write-out '%{http_code}
' "http://127.0.0.1:$endpoint" || exit 1
done
```

## Containers

- `docker compose up --build -d` starts the nginx client image (`client/Dockerfile`) at http://127.0.0.1:8012 and the API image (`server/Dockerfile`) behind it on the internal network. nginx serves the static files, renders `/config.js` from `APP_*` variables at start (only those set in the shell), and proxies `/api`, `/live`, and `/ready` to the server. `docker compose down` stops it; add `-v` to delete the data volume.
- Secrets come from `server/.env` through `env_file` at run time and never enter an image. Compose overrides `UYEPRESS_DATA_DIR` with `/data`, a path inside the `uyepress-data` volume (`<project>_uyepress-data`), so the database and covers survive `down` and `up`.
- The client forwards the browser's `Host` header, so `UYEPRESS_ALLOWED_HOSTS` (a JSON list, default `["localhost","127.0.0.1","server"]`) must include the public domain in production.
- Deployment shape: the client container sits behind the separate infra-edge gateway, which does TLS, rate limits, and security headers and proxies a site to `127.0.0.1:8012`. Follow-up: add a uyepress site to infra-edge.
