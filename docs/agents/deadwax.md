# deadwax

Draft. Stages 2 and 5 of the review-editor plan complete it.

[deadwax](https://github.com/rwrotson/deadwax) builds the reference dossier for an artist and album: identity, tags, links, texts, credits, metrics, and, from v0.4.0, artwork.

## Dependency pin

`server/pyproject.toml` pins a git tag through a uv source (`uv add "deadwax @ git+https://github.com/rwrotson/deadwax@<tag>"` writes both entries):

```toml
dependencies = [
  "deadwax",
]

[tool.uv.sources]
deadwax = { git = "https://github.com/rwrotson/deadwax", rev = "v0.3.0" }
```

Bump the tag only to a released deadwax version with the same `uv add` command in `server/`, and commit `pyproject.toml` with `uv.lock`.

## Local development against a checkout

To work on deadwax and uyepress together, temporarily replace the `deadwax` entry in `[tool.uv.sources]` of `server/pyproject.toml` with a path source and run `uv sync --all-groups` in `server/`:

```toml
[tool.uv.sources]
deadwax = { path = "/Users/rwrotson/dev/personal/deadwax", editable = true }
```

Never commit the override or the `uv.lock` it produces. Before committing, restore the git source and run `uv lock` so the lock points at the git tag again. Restart FastAPI after changing the checkout.

## Mapping boundary

- Only `app.infra` imports `deadwax`. `app.infra.deadwax` owns the single `Deadwax(LookupConfig(...))` per lifespan, its cache in the data directory, and credentials from settings, and maps `Dossier` into the service-level `LookupResult`.
- `app.api` may use deadwax's Pydantic `Dossier` as a `response_model`, so the client gets full types through OpenAPI. It must not call deadwax.
- `app.services` never imports deadwax; it depends on the `ReferenceLookup` Protocol. import-linter enforces this.
- Persist the dossier as `Dossier.model_dump(mode="json")` with the deadwax version.

## Tests

- Test `app.infra.deadwax` with `httpx.MockTransport` passed as deadwax's `transport`; never reach real sources.
- Service tests use a `FakeLookup` that returns a `LookupResult`.
