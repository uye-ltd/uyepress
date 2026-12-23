# Local services and containers

Run installers and `docker compose` from the repository root.

| Service  | LaunchAgent                | Port | Installer                                |
| -------- | -------------------------- | ---- | ---------------------------------------- |
| FastAPI  | `dev.uyepress.local`       | 8010 | `./scripts/install-launch-agent.sh`      |
| Vite     | `dev.uyepress.vite.local`  | 8011 | `./scripts/install-vite-launch-agent.sh` |
| Postgres | compose service `postgres` | 5433 | `docker compose up -d postgres`          |
| TRAWL    | compose service `trawl`    | 8192 | `docker compose up -d trawl`             |

- Ports 8000–8002 belong to mixtable on the same machine. Never start uyepress there. The compose stack publishes `127.0.0.1:8012` (client) and `127.0.0.1:5433` (Postgres); never bind 8010 or 8011 from a container.
- Find agents with `launchctl list | rg -F -e dev.uyepress.local -e dev.uyepress.vite.local`. Install missing agents and avoid starting a second server on an occupied port.
- Restart with `launchctl kickstart -k "gui/$(id -u)/<label>"`. Restart FastAPI after backend changes or after editing `server/.env`. Vite normally stays running.
- FastAPI must keep running (`KeepAlive`, `RunAtLoad`): the scheduler publishes delayed posts from inside the server process.
- Logs are in `~/Library/Logs/Uyepress/` (`server.log`, `server-error.log`, `vite.log`, `vite-error.log`). Data is in `~/Library/Application Support/Uyepress/`.
- When a sandbox blocks loopback probes, LaunchAgents, or the uv cache, rerun with elevated permissions.

## Postgres

- FastAPI needs Postgres. `docker compose up -d postgres` starts `postgres:18` on `127.0.0.1:5433` with data in the `uyepress-postgres` volume. On first start `scripts/postgres/init-tenant.sh` provisions the database `uyepress`, the owner role `uyepress_owner` (migrations), and the runtime role `uyepress_app` (row access in tables the owner creates), mirroring the infra-postgres tenant. Passwords are local development values: `uyepress_owner`, `uyepress_app`, and `postgres` for the superuser.
- `server/.env` needs `UYEPRESS_DATABASE__URL` and `UYEPRESS_DATABASE__MIGRATION_URL`; copy both lines from `server/.env.example`. Startup migrates as the owner.
- Admin routes need a session. Put a single-quoted `UYEPRESS_AUTH__ADMIN_PASSWORD_HASH` (from `cd server && uv run python -m app.tools.hash_password`) and a `UYEPRESS_AUTH__SESSION_SECRET` (`openssl rand -hex 32`) in `server/.env`, restart FastAPI, and sign in; e2e runs pipe a known password into the same tool. Sign-in through Keycloak stays off without `UYEPRESS_KEYCLOAK__*`, and the sign-in page then shows only the password. There is no bypass. Without a hash `/live` stays 200 and admin routes answer 401.
- `psql`: `docker compose exec postgres psql -U uyepress_app -d uyepress`. `docker compose down -v` deletes the database volume too.
- `uv run poe check` does not use this database: it reads `UYEPRESS_TEST_DATABASE_URL` or starts its own container through Docker.
- Copy an old SQLite `uyepress.db` once with `uv run python -m app.tools.migrate_sqlite <path>` in `server/` (see the server README).

## TRAWL

From the repository root, start the container and wait for it to become healthy.

```sh
docker compose up -d trawl
docker compose ps trawl
curl --noproxy '*' -fsS http://127.0.0.1:8192/health
```

The image can take a few minutes to initialize. Compose publishes the container's port
8191 on host loopback port 8192. The LaunchAgent and archive importer use
`http://127.0.0.1:8192/scrape`, and the Compose API uses `http://trawl:8191/scrape`.
Inspect startup with `docker compose logs trawl` and stop it with
`docker compose stop trawl`. FastAPI can start while TRAWL is stopped.

If startup times out while resolving GeoIP, export `BROWSER_GEOIP_IP` with the public IP
of the intended browser egress, then rerun `docker compose up -d trawl`.
If the host cannot start both browsers within the launch timeout, use
`UYEPRESS_TRAWL_BROWSER_POOL_SIZE=1 docker compose up -d trawl`.

## Settings and secrets

The FastAPI agent runs in `server/`, so the server reads `server/.env` (`UYEPRESS_*`, nested fields with `__`). Put secrets such as `UYEPRESS_TELEGRAM__BOT_TOKEN` and `UYEPRESS_UYEDIG__*` keys there; the installer does not copy them into the plist. Non-secret `UYEPRESS_*` and `APP_*` variables exported while running the installer are persisted in the agent environment, for example `UYEPRESS_SCHEDULER__INTERVAL_SECONDS=10 ./scripts/install-launch-agent.sh`.

## Readiness

```sh
for endpoint in 8010/live 8011/; do
  curl --noproxy '*' --fail --silent --show-error --output /dev/null \
    --write-out '%{http_code}
' "http://127.0.0.1:$endpoint" || exit 1
done
```

## Containers

- `docker compose up --build -d` starts Postgres, the nginx client image (`client/Dockerfile`) at http://127.0.0.1:8012, and the API image (`server/Dockerfile`) behind it on the internal network. The API container connects to the `postgres` service with the local role passwords (overriding the DSNs in `server/.env`), so it shares the database with the LaunchAgent server; only one of them should run the scheduler with a bot token at a time. nginx serves the static files and proxies `/api`, `/live`, and `/ready` to `API_UPSTREAM` (default `http://server:8010`), resolving it per request through `NGINX_RESOLVER` (default Docker's `127.0.0.11`), so the client starts without the server. At start the entrypoint renders `/config.js` from `APP_*` variables (only those set in the shell) and the nginx conf into `/tmp/nginx`, so the image runs with `read_only: true` plus tmpfs on `/var/cache/nginx`, `/var/run`, and `/tmp`. The SPA shell is processed by nginx SSI: `client/index.html` includes `/api/v1/public/meta?path=$request_uri`, and if that call fails or returns nothing nginx outputs the fallback `<title>`/description block instead. Hashed `/assets/` are cached for a year (immutable); `index.html` and `/config.js` are `no-cache`.
- Releases: `.github/workflows/deploy.yml` runs on push to `main`: server and client checks, then builds `ghcr.io/uye-ltd/uyepress-server` and `uyepress-client` tagged with the commit SHA (revision label, no provenance/SBOM), signs each digest with cosign keyless, verifies the signature, and only then moves `latest` for both. The host executor verifies that exact workflow identity, so keep the file name and `main` as the only trigger. `docker compose down` stops it; add `-v` to delete the data volume.
- Secrets come from `server/.env` through `env_file` at run time and never enter an image. Compose overrides `UYEPRESS_DATA_DIR` with `/data`, a path inside the `uyepress-data` volume (`<project>_uyepress-data`), so covers survive `down` and `up`.
- The client forwards the browser's `Host` header, so `UYEPRESS_ALLOWED_HOSTS` (a JSON list, default `["localhost","127.0.0.1","server"]`) must include the public domain in production.
- Deployment shape: the client container sits behind the separate infra-edge gateway, which does TLS, rate limits, and security headers and proxies a site to `127.0.0.1:8012`. Follow-up: add a uyepress site to infra-edge.
