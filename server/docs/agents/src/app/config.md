# Config

- `src/app/config/settings.py` defines `Settings` (Pydantic Settings): defaults in code, `UYEPRESS_*` environment variables, and `.env`. Nested sections use `__` (`UYEPRESS_TELEGRAM__BOT_TOKEN`): `telegram`, `deadwax`, `covers`, `scheduler`, `lookup`.
- `data_dir` (default `~/Library/Application Support/Uyepress`, `~` expanded) derives `database_path`, `covers_dir`, and `deadwax_cache_path`. Tests point `HOME` and `data_dir` at temporary directories; never touch the real one.
- Every field needs a `description`; a test enforces it.
- Every setting must appear in `.env.example`; a test enforces it. Also update README when a setting is public.
- `create_app()` owns one settings instance and lifespan binds it through a FastAPI dependency provider. Do not read the environment elsewhere or keep module-level mutable settings.
- `load_frontend_config()` is the only reader of `APP_*` variables; it publishes the keys of `FRONTEND_CONFIG_KEYS`, which a test keeps equal to the client's `appConfigSchema`.
- `app.config` imports nothing from the other application packages; import-linter enforces it.
- A setting that holds a credential is a `SecretStr | None` defaulting to `None`, so the app starts without it, and gets step-by-step instructions in a README "Credentials" section in the same change.
- Ruff `banned-api` bans `os.environ`, `os.getenv` and `os.putenv` outside `src/app/config/` and `tests/`.
