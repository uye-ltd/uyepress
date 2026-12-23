# Config

- `src/app/config/settings.py` defines `Settings` (Pydantic Settings): defaults in code, `UYEPRESS_*` environment variables, and `.env`. Nested sections use `__` (`UYEPRESS_TELEGRAM__BOT_TOKEN`): `database`, `telegram`, `uyedig`, `spotify`, `covers`, `scheduler`, `lookup`, `reader`, `auth`, and the optional `keycloak` (None when unset; an incomplete section stops the start). `public_base_url` (no trailing slash) is the public site origin; `site_link_base_url` is it, or None for a loopback host.
- `database.url` (runtime DSN, required at startup) and `database.migration_url` (owner DSN for migrations; the runtime DSN when unset) are `SecretStr`, because DSNs carry passwords.
- `data_dir` (default `~/Library/Application Support/Uyepress`, `~` expanded) derives `covers_dir` and `uyedig_cache_path`. Tests point `HOME` and `data_dir` at temporary directories; never touch the real one.
- Every field needs a `description`; a test enforces it.
- Every setting must appear in `.env.example`; a test enforces it. Also update README when a setting is public.
- `create_app()` owns one settings instance and lifespan binds it through a FastAPI dependency provider. Do not read the environment elsewhere or keep module-level mutable settings.
- `app.config` imports nothing from the other application packages; import-linter enforces it.
- A setting that holds a credential is a `SecretStr | None` defaulting to `None`, so the app starts without it, and gets step-by-step instructions in a README "Credentials" section in the same change.
- Ruff `banned-api` bans `os.environ`, `os.getenv` and `os.putenv` outside `src/app/config/` and `tests/`.
