# uyepress

- Check Git status before editing and preserve existing changes. Keep secrets and local `.env` files untracked.

## Where to find instructions

Before editing, read every guide that applies.

- Work in `client/` → [Frontend](client/AGENTS.md).
- Work in `server/`, including tests → [Backend](server/AGENTS.md).
- Changing how the interface looks, or adding a visual component → [Design system](docs/agents/design-system.md) and [Styling](docs/agents/styling.md).
- Rendering or publishing posts to Telegram on either side → [Telegram](docs/agents/telegram.md) alongside the frontend or backend guide.
- Reference lookup through deadwax, or changing the deadwax pin → [deadwax](docs/agents/deadwax.md).
- Work on `scripts/`, local services, or packaging → [Local development](docs/agents/local-dev.md).

## Local verification

- Keep FastAPI on port 8010 and Vite on 8011. Ports 8000–8002 belong to mixtable on the same machine; never bind them. Inspect frontend changes in Vite, which proxies `/api` to FastAPI.
- Restart FastAPI after backend changes. To refresh its packaged frontend, run `./scripts/sync-frontend.sh` from the root, then restart FastAPI.
- Before reporting a change complete, confirm HTTP 200 on `:8010/` and `:8011/`. See the [local runbook](docs/agents/local-dev.md) for the LaunchAgent commands.

## Commits

After each significant, verified change, send a one-line English Conventional Commit message and pause for the user to continue. Leave commit creation and amendments to the user.
