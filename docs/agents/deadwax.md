# deadwax

[deadwax](https://github.com/rwrotson/deadwax) builds the reference dossier for an artist and album: identity, tags, links, texts, credits, metrics, and, from v0.4.0, artwork.

## Dependency pin

`server/pyproject.toml` pins a git tag through a uv source (`uv add "deadwax @ git+https://github.com/rwrotson/deadwax@<tag>"` writes both entries):

```toml
dependencies = [
  "deadwax",
]

[tool.uv.sources]
deadwax = { git = "https://github.com/rwrotson/deadwax", rev = "v0.8.0" }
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

The app and archive importer use TRAWL for browser-backed requests. Keep
`UYEPRESS_DEADWAX__BROWSER_BACKEND=trawl` and run browsers in the container. Never launch
Patchright or Nodriver locally for uyepress. Deadwax still uses plain HTTP where the source
supports it. FastAPI starts and serves `/live` when TRAWL is down.

- `UYEPRESS_DEADWAX__TRAWL_URL` defaults to `http://127.0.0.1:8192/scrape` on the host.
  Compose sets it to `http://trawl:8191/scrape`.
- `UYEPRESS_DEADWAX__GENIUS_TOKEN` and `UYEPRESS_DEADWAX__SOUNDCLOUD_CLIENT_ID` are optional
  secrets. See [Credentials](../../server/README.md#credentials) for setup.
- Compose uses `ghcr.io/germondai/trawl:2.0.0@sha256:41d1108393111dc5755238db370366bb0355a7435bd58262d0e30694173ad08b`.
  The container healthcheck calls `http://127.0.0.1:8191/health`. The host probe uses
  `http://127.0.0.1:8192/health`. See the [local runbook](local-dev.md#trawl).

- Only `app.infra` calls `deadwax`. `app.infra.deadwax.open_deadwax_lookup()` opens the single `Deadwax(LookupConfig(...))` per lifespan (`open_container()` in `server/src/app/container.py` enters it): the response cache is `deadwax-cache.sqlite` in the data directory, `adapter_timeout` and `concurrency` come from `UYEPRESS_DEADWAX__*` (the adapter timeout also sets deadwax's per-request HTTP timeout, which caps TRAWL's scrape deadline two seconds below it), and the Last.fm, Discogs, Spotify, and YouTube credentials are passed as `SecretStr`. Lookups ask for an `AlbumQuery` with every facet from the shared album sources.
- `ALBUM_LOOKUP_SOURCES` in `server/src/app/infra/deadwax.py` is the single source of truth for that set: the 22 album adapters that ordinary review lookups and the UYEBAR archive `--enrich` share, pinned by name (MusicBrainz, YouTube, and ListenBrainz stay out) so a deadwax upgrade adds an adapter only when the constant is edited. `lookup_config()` passes the tuple as `LookupConfig.default_sources`, so a lookup opened without `include` runs exactly that set; the archive importer assigns the same tuple to `LookupCache.sources` and passes it as the `include` of `open_archive_lookup()`. Excluding the `youtube` adapter limits lookups only — the tech part's YouTube slot still fills from other adapters and from original VK links.
- `ReferenceLookup.lookup(artist, album, *, year=None, label=None)` fills `AlbumQuery(year=, label=)` (from v0.5.0). The hints only rank the matches for the artist and title, and a match that contradicts them is still returned when it is the only one. For a compilation (artist `VA`, `Various` and the like, from v0.6.0) the label also identifies it on Bandcamp, where the label is often the credited artist; the tech part always shows `VA`. Reviews store them as `year_query` and `label_query` and pass them on every lookup, repeated ones included. When Discogs ties on rank (v0.4.1+), it reports an "ambiguous" source error; deadwax records it for that source and the dossier is built from the others.
- `to_lookup_result()` maps `Dossier` into the service-level `LookupResult`: identity artist, title, date, and label names; tags (without episode-context tags) and links with their distinct source counts; `cover_candidates` from `Dossier.artwork`: only `front` artwork with an album scope (`release` or `release_group`, not artist or label), as `CoverCandidate(url, width, height, source, thumbnail_url)` with the distinct source names joined by `, `, in deadwax's order with repeated URLs dropped. Requests set `artwork_min_size` to `UYEPRESS_COVERS__MIN_SIZE`. Downloading happens in `app.services.cover_collection`, never in the mapping.
- `app.api` may use deadwax's Pydantic `Dossier` as a `response_model`, so the client gets full types through OpenAPI. It must not call deadwax.
- `app.services` never imports deadwax; it depends on the `ReferenceLookup` Protocol. import-linter enforces this.
- Persist the dossier as `Dossier.model_dump(mode="json")` with the deadwax version.

## Archive resume

The archive importer keeps the whole `Deadwax.lookup` call intact. In v0.8.0
(`6ebdf130e75a867477476cfde883d3432d6f499f`), the client returns a merged `Dossier` and
accepts source filters. The `adapter.end` trace marks completion, and the final dossier
preserves adapter errors. The trace carries summaries, and the HTTP cache stores
responses. Neither supplies replayable adapter output. The internal `Partial` results
also include facts the final merge discards. Before each pass (`identity`, `enrich`,
`links`), deadwax merges earlier partials to supply identity, IDs, and links to the
next adapters.

Source-level resume needs a public checkpoint interface on `Deadwax.lookup`. It must
emit each adapter's validated, serializable `Partial` and completion outcome as soon as
the adapter finishes, and accept saved partials keyed by pass, adapter, and effective
lookup context. Bind the checkpoint to the original request, source set, and deadwax
version. On replay, the orchestrator must insert reusable partials in the original
adapter order, retry failed or missing work, and rebuild each later pass's context
through the existing merge. It must rerun later adapters whose input context changed,
then use the existing final merge and request trimming.

## Tests

- Test `app.infra.deadwax` with `httpx.MockTransport` passed as deadwax's `transport` and `include=[...]` limited to the sources with canned responses; never reach real sources. Test the mapping on `Dossier` models built directly.
- Service and API tests use a `FakeLookup` (`server/tests/fakes.py`) that returns a `LookupResult`; the `app` fixture passes it to `create_app(reference_lookup=...)`.
