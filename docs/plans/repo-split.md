# Plan: split the repository into server and client

## Status and recommendation

A public multi-user app does not require splitting the repository. It requires splitting the deployment (static client + API), and that works in the monorepo too. After a split, every feature that touches both the API and the UI becomes two pull requests, a schema sync, and a version pin. Split only when the two sides get separate owners, access rights, or release cadences. If the split happens, follow this plan; the decisions below are agreed.

## Decisions

- Create two new repositories in `uye-ltd`, `uyepress-server` and `uyepress-client`, with `git filter-repo --subdirectory-filter server|client`, keeping history. Archive `uye-ltd/uyepress` with a README that points to both.
- Deployment: the client is static files served on their own; the server serves only the API. On one domain, a reverse proxy sends `/api` to FastAPI, so admin cookies work without CORS.
- Contract: the server repository commits `openapi.json` and checks it in CI. The client pulls it by server tag or commit with `pnpm api:pull`.

## Coupling to cut

| Coupling       | Today                                                                                                                                                                                 | After                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenAPI export | `client/package.json` `api:export` runs `uv run --project ../server python -m app.openapi`; the poe task `openapi` in `server/pyproject.toml` writes `../client/openapi/openapi.json` | The server writes `openapi.json` at its root, and server CI fails when the file is stale. Client `api:pull` downloads it from the raw URL at a server ref pinned in `client/openapi/SOURCE`, or locally from `../uyepress-server` or `http://127.0.0.1:8010/openapi.json`                                                                                                                                                                                            |
| Client CI      | Installs uv and the server for `api:check`                                                                                                                                            | `api:check` only compares the generated client with the committed `openapi.json`; no Python                                                                                                                                                                                                                                                                                                                                                                          |
| Packaging (done) | `scripts/sync-frontend.sh` and `build-wheel.sh` copy `client/dist` into `server/src/app/frontend/`; `mount_frontend` in `server/src/app/main.py` serves it together with `/config.js`| Remove `mount_frontend`, `FRONTEND`, `load_frontend_config`, the `frontend/` ignore, and both scripts from the server. `client/scripts/runtime-config.ts` generates `/config.js` when the client is deployed                                                                                                                                                                                                                                                         |
| Git hooks      | A root `lefthook.yml` with `rc: client/scripts/hooks-env.sh`; commitlint comes from the client                                                                                        | Each repository gets its own `lefthook.yml` with its own jobs. Both keep gitleaks, large-files, actionlint, and commitlint; the server gets commitlint through `npx`, or through a minimal `package.json`                                                                                                                                                                                                                                                            |
| CI, dependabot | `.github/workflows/{client,server}-ci.yml` with path filters; one `dependabot.yml`                                                                                                    | Each repository gets its own workflow without path filters and its own dependabot (uv or npm, plus actions)                                                                                                                                                                                                                                                                                                                                                          |
| Docs           | Root `AGENTS.md`; in `docs/agents/`, `design-system.md` and `styling.md` belong to the client, `deadwax.md` to the server, and `telegram.md` and `local-dev.md` to both               | Client: design system, styling, the client half of the Telegram guide. Server: deadwax, the canonical Telegram guide (body contract, rendering rules), the server half of local development. Rewrite the relative links (`../../server/...`, `../../client/...`) in `AGENTS.md`, `README.md`, `client/AGENTS.md`, `client/docs/architecture.md`, `client/src/shared/AGENTS.md`, `server/AGENTS.md`, `server/README.md`, `server/docs/agents/**`, and `docs/agents/*` |
| Local services | `scripts/install-launch-agent.sh` (FastAPI on 8010); `install-vite-launch-agent.sh` and `run-vite.sh` (Vite on 8011, proxying through `DEV_API_PROXY_TARGET`)                         | The server repository keeps the FastAPI agent and the client repository keeps the Vite agents. Both `AGENTS.md` files keep the ports and the ban on 8000–8002                                                                                                                                                                                                                                                                                                        |

## Steps

1. Merge `feat/review-editor` and all other open work into `main`, then freeze the monorepo.
2. Decouple inside the monorepo first, without moving files, in one verifiable pull request:
   - the server writes `server/openapi.json`;
   - client `api:pull` reads the schema from a path or URL;
   - frontend packaging leaves the server;
   - the jobs in `lefthook.yml` are split so each side runs from its own folder.

   CI must be green.

3. In fresh clones, run `git filter-repo --subdirectory-filter server` and `git filter-repo --subdirectory-filter client`. Move the shared files in: `docs/agents/*`, scripts, a `lefthook.yml` per repository, a workflow, dependabot, `LICENSE`, parts of `.gitignore`, and a new `AGENTS.md` with `CLAUDE.md`.
4. Create both repositories on GitHub and push. Set branch protection and secrets: client CI needs no secrets, and the server needs them only for deployment.
5. Tag `v0.1.0` on `uyepress-server` right after the split and point `api:pull` at that tag.
6. Repoint the LaunchAgents at the new checkouts (`~/dev/uye/uyepress-server`, `~/dev/uye/uyepress-client`). Keep ports 8010 and 8011.
7. Push the final state of `uye-ltd/uyepress` to the remote: `main`, any branches worth keeping, and tags. Only then commit the README that points to both new repositories, push it, and archive the repository.

## Workflow after the split

To change the API, open a server pull request with the endpoint and `openapi.json`, merge it, and tag a release. Then open a client pull request that runs `pnpm api:pull <tag>` and `pnpm api:generate` and changes the UI. Keep API changes additive under `/api/v1`, so the deployed client keeps working while the server ships first.

## Verification

- Server repository: `uv run poe check` passes, the wheel contains no `frontend/`, and `GET :8010/live` answers 200. A deliberate API change fails the `openapi.json` check.
- Client repository: `pnpm check` and `pnpm test:e2e` pass without Python. Vite on 8011 proxies `/api` to 8010. `pnpm api:pull` followed by `pnpm api:check` passes.
- Hooks run in both repositories (`lefthook run pre-commit`), and commitlint rejects a malformed message.
