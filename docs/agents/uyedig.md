# uyedig

[uyedig](https://github.com/uye-ltd/uyedig) builds the reference dossier for an artist and album: identity, tags, links, texts, credits, metrics, and, from v0.4.0, artwork.

## Dependency pin

`server/pyproject.toml` pins a git tag through a uv source (`uv add "uyedig[stealth] @ git+https://github.com/uye-ltd/uyedig@<tag>"` writes both entries):

```toml
dependencies = [
  "uyedig[stealth]",
]

[tool.uv.sources]
uyedig = { git = "https://github.com/uye-ltd/uyedig", rev = "v0.13.0" }
```

Bump the tag only to a released uyedig version with the same `uv add` command in `server/`, and commit `pyproject.toml` with `uv.lock`.

## Local development against a checkout

To work on uyedig and uyepress together, temporarily replace the `uyedig` entry in `[tool.uv.sources]` of `server/pyproject.toml` with a path source and run `uv sync --all-groups` in `server/`:

```toml
[tool.uv.sources]
uyedig = { path = "/Users/rwrotson/dev/uye/uyedig", editable = true }
```

Never commit the override or the `uv.lock` it produces. Before committing, restore the git source and run `uv lock` so the lock points at the git tag again. Restart FastAPI after changing the checkout.

## Mapping boundary

The app and archive importer use TRAWL for browser-backed requests. Keep
`UYEPRESS_UYEDIG__BROWSER_BACKEND=trawl` and run browsers in the container. Never launch
Patchright or Nodriver locally for uyepress. Uyedig still uses plain HTTP where the source
supports it. FastAPI starts and serves `/live` when TRAWL is down.

- `UYEPRESS_UYEDIG__TRAWL_URL` defaults to `http://127.0.0.1:8192/scrape` on the host.
  Compose sets it to `http://trawl:8191/scrape`.
- `UYEPRESS_UYEDIG__GENIUS_TOKEN` and `UYEPRESS_UYEDIG__SOUNDCLOUD_CLIENT_ID` are optional
  secrets. See [Credentials](../../server/README.md#credentials) for setup.
- Compose uses `ghcr.io/germondai/trawl:2.0.0@sha256:41d1108393111dc5755238db370366bb0355a7435bd58262d0e30694173ad08b`.
  The container healthcheck calls `http://127.0.0.1:8191/health`. The host probe uses
  `http://127.0.0.1:8192/health`. See the [local runbook](local-dev.md#trawl).

- Only `app.infra` runs uyedig lookups. `app.infra.uyedig.open_uyedig_lookup()` opens the single `Uyedig(LookupConfig(...))` per lifespan (`open_container()` in `server/src/app/container.py` enters it): the response cache is `uyedig-cache.sqlite` in the data directory, `adapter_timeout` and `concurrency` come from `UYEPRESS_UYEDIG__*` (the adapter timeout also sets uyedig's `http.remote_timeout`, which caps TRAWL's scrape deadline two seconds below it; direct requests keep uyedig's `http.timeout` of 15 s), and the Last.fm, Discogs, Spotify, and YouTube credentials are passed as `SecretStr`. Lookups ask for an `AlbumQuery` with every facet from the shared album sources.
- `ALBUM_LOOKUP_SOURCES` in `server/src/app/infra/uyedig.py` is the single source of truth for that set: the 22 album adapters that ordinary review lookups and the UYEBAR archive `--enrich` share, pinned by name (MusicBrainz, YouTube, and ListenBrainz stay out) so a uyedig upgrade adds an adapter only when the constant is edited. `lookup_config()` passes the tuple as `LookupConfig.default_sources`, so a lookup opened without `include` runs exactly that set; the archive importer assigns the same tuple to `LookupCache.sources` and passes it as the `include` of `open_uyedig_lookup()`. Excluding the `youtube` adapter limits lookups only — the tech part's YouTube slot still fills from other adapters and from original VK links.
- `ReferenceLookup.lookup(artist, album, *, year=None, label=None)` fills `AlbumQuery(year=, label=)` (from v0.5.0). The hints only rank the matches for the artist and title, and a match that contradicts them is still returned when it is the only one. For a compilation (artist `VA`, `Various` and the like, from v0.6.0) the label also identifies it on Bandcamp, where the label is often the credited artist; the tech part always shows `VA`. Reviews store them as `year_query` and `label_query` and pass them on every lookup, repeated ones included. When Discogs ties on rank (v0.4.1+), it reports an "ambiguous" source error; uyedig records it for that source and the dossier is built from the others.
- `to_lookup_result()` maps `Dossier` into the service-level `LookupResult`: identity artist, title, date, and label names; tags (without episode-context tags) and links with their distinct source counts; `cover_candidates` from `Dossier.artwork`: only `front` artwork with an album scope (`release` or `release_group`, not artist or label), as `CoverCandidate(url, width, height, source, thumbnail_url)` with the distinct source names joined by `, `, in uyedig's order with repeated URLs dropped. Requests set `artwork_min_size` to `UYEPRESS_COVERS__MIN_SIZE`. Downloading happens in `app.services.cover_collection`, never in the mapping.
- `app.api` may use uyedig's Pydantic `Dossier` as a `response_model`, so the client gets full types through OpenAPI. It must not call uyedig.
- `app.services` never imports uyedig; it depends on the `ReferenceLookup` Protocol. import-linter enforces this.
- Persist the dossier as `Dossier.model_dump(mode="json")` with the uyedig version.

## Archive resume

The archive importer calls `Uyedig.lookup` with `resume` and `on_checkpoint` from
v0.9.0. It stores terminal `AdapterCheckpoint` results per release part by pass,
source, and context. Uyedig validates the request, selected sources, and version,
replays matching results in adapter order, and reruns failed or missing work. Changes
to merged inputs invalidate the affected later checkpoints. The importer uses the
final dossier's diagnostics and the adapter checkpoints to verify source coverage.

The SQLite HTTP cache also stores host rate-limit deadlines across runs. Cache hits
can still succeed during a cooldown. Archive retries use the existing bounded
backoff and report the deadline returned by uyedig. From v0.9.1, Odesli pages
carrying an embedded 429 or 502 and incomplete AllMusic release pages are ignored
when found in the HTTP cache and are never saved as successful responses.
From v0.9.2, uyedig also ignores cached Wikidata overload responses embedded in
HTTP 200 and reports a retry deadline for fresh overloads.
From v0.9.3, the AllMusic and Album of the Year adapters read non-linked credits
from the release header. Archive confirmation uses the library's exact comparison
for equivalent numbered album titles.
From v0.11.0, album matching treats a trailing EP, Single, or Mixtape as optional and
prefers the same wording when both exist. Discogs search also finds releases without a
master.

From v0.12.0, TRAWL may use its fallback proxy (tier 4) for Beatport, Forced Exposure,
AllMusic, Album of the Year, Boomkat and Norman Records once the direct route has failed.

Sources whose site hangs or refuses the network of the server go through a proxy at once:
`UYEPRESS_UYEDIG__PROXY_URL` is the proxy and `UYEPRESS_UYEDIG__PROXY_SOURCES` a JSON array of
source names. TRAWL uses the same proxy for them (from v0.13.0), so the address must work from
TRAWL too. An unknown source name stops the server at startup.

## Tests

- Test `app.infra.uyedig` with `httpx.MockTransport` passed as uyedig's `transport` and `include=[...]` limited to the sources with canned responses; never reach real sources. Test the mapping on `Dossier` models built directly.
- Service and API tests use a `FakeLookup` (`server/tests/fakes.py`) that returns a `LookupResult`; the `app` fixture passes it to `create_app(reference_lookup=...)`.
