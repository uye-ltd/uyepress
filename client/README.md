# uyepress interface

React source for the uyepress review editor. The production build is served by nginx (`Dockerfile`), which proxies the API to the FastAPI server.

Use Node 24 and pnpm 12 from `mise.toml`. Run `pnpm install --frozen-lockfile`, then `pnpm dev` for Vite development at `http://127.0.0.1:8011/`; `/api` is proxied to FastAPI at `http://127.0.0.1:8010/`.

The application uses Feature-Sliced Design, TanStack Router and Query, CSS Modules on Base UI primitives, and an API client generated from `openapi/openapi.json`. Run `pnpm check` for the full gate (`fmt:check`, `typecheck`, `lint`, `lint:css`, `lint:arch`, `lint:dead`, `api:check`, and `test` with coverage); `pnpm test:e2e` runs the Playwright tests.

See [docs/getting-started.md](docs/getting-started.md), [docs/architecture.md](docs/architecture.md), [docs/testing.md](docs/testing.md), [docs/configuration.md](docs/configuration.md), and [AGENTS.md](AGENTS.md).
