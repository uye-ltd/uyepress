# Public reader and admin sign-in

Read alongside the layer guides when changing the public read API, link previews, slugs, or admin sign-in. The product plan is [docs/plans/public-reader.md](../../../../docs/plans/public-reader.md).

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/slugs.py` | `slugify`, `slug_base`, `unique_slug`, `belongs_to` |
| `src/app/services/auth.py` | `AdminAuth` (sign-in, session tokens), `LoginThrottle`, the `PasswordVerifier` port, and the auth errors |
| `src/app/services/identity.py` | `authorize_admin`, the `IdentityVerifier` port, and the 403 errors of the Keycloak login |
| `src/app/services/reader.py` | `ReaderService`, the `PublishedReviews` port, cards, filters, facets, cursors, and related groups |
| `src/app/infra/passwords.py` | `Argon2PasswordVerifier`, `hash_password` |
| `src/app/infra/keycloak.py` | `KeycloakVerifier`, `SigningKeys` |
| `src/app/infra/reader.py` | `SqlPublishedReviews`: visible reviews (`published` and `archive`) |
| `src/app/api/dependencies/auth.py` | `authenticate_admin`, `require_admin`, `require_same_origin`, `client_address` |
| `src/app/api/v1/auth.py`, `public.py`, `meta.py` | Routes and the `<head>` fragment |
| `src/app/tools/hash_password.py` | `python -m app.tools.hash_password` |

## Admin sign-in

- One admin. `UYEPRESS_AUTH__ADMIN_PASSWORD_HASH` holds an argon2id hash (`$argon2id$...`); without one, or with another kind of hash, sign-in is disabled, startup logs `admin_login_disabled`, every admin route answers 401, and the app still starts. `argon2` verification runs in a worker thread.
- `POST /api/v1/auth/login {password}` sets the session cookie (`UYEPRESS_AUTH__COOKIE_NAME`, default `uyepress_session`): `HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` of `UYEPRESS_AUTH__SESSION_TTL_DAYS` (30), and `Secure` when `UYEPRESS_AUTH__COOKIE_SECURE` is true (default: only in production). `POST /auth/logout` deletes it. `GET /auth/me` answers `{admin, denied, keycloak}` and never 401 or 403.
- The cookie is a stateless token `v1.<issued unix time>.<HMAC-SHA256>`. The key is `HMAC(UYEPRESS_AUTH__SESSION_SECRET, password hash)`, so changing the password or the secret ends every session; logout only removes the cookie. Without a secret the key is random per process (sessions end on restart; several workers would not share it). A token from the future (beyond 5 minutes of skew) or older than the TTL is refused.
- Throttling, in memory per process: after 5 failures of one client address (`request.client`, as uvicorn resolves proxy headers) each further failure doubles the wait from 2 s up to 15 min; the same applies to all clients together after 30 failures. Failures older than 30 minutes are forgotten; a correct password clears the client's count. A throttled attempt answers 429 with `Retry-After` and does not verify the password. The edge rate limit on `/api/v1/auth/login` comes first.
- `require_admin` guards every route except `/live`, `/ready`, `/api/v1/auth/*`, and `/api/v1/public/*`: `app/api/v1/__init__.py` includes the admin routers under one router with that dependency. `tests/api/test_auth.py` calls every other OpenAPI operation without the cookie and expects 401 (problem type `admin-required`).
- CSRF: `SameSite=Strict` plus `require_same_origin` on unsafe methods of admin routes, login, and logout. It refuses (403) `Sec-Fetch-Site: cross-site` or `same-site`, and an `Origin` whose host is not the request `Host`, the host of `UYEPRESS_PUBLIC_BASE_URL`, or a CORS origin. Requests without these headers (curl, tests) pass.
- Local development and e2e: generate a hash with `uv run python -m app.tools.hash_password` (or `printf 'pw\n' | uv run python -m app.tools.hash_password` in scripts), put it in `server/.env` in single quotes, and restart. There is no bypass; tests sign their own tokens (`tests.conftest.admin_token`) for the `client` fixture.

## Login through Keycloak

Off until `UYEPRESS_KEYCLOAK__ISSUER` and `UYEPRESS_KEYCLOAK__INTERNAL_URL` are set; with only one of them the server does not start. [uye-gate](https://github.com/uye-ltd/uye-gate) signs people in, keeps their tokens, and adds `Authorization: Bearer <access token>` to `/api/` requests; the realm side is in the README of [infra-keycloak](https://github.com/uye-ltd/infra-keycloak), "uyepress" and "Levels".

- The server verifies every token itself: RS256 only, `iss`, `aud` contains `uyepress-api`, `azp` is `uyepress`, `typ` is `Bearer`, not expired (30 s of skew). `roles` must contain `admin`, and `acr` must be the string `"2"`: a login with a passkey, or with a password and a second factor.
- **A request with a bearer token is judged by the token alone**; the password cookie does not rescue it. Without a token the cookie decides, so both logins work side by side.
- Answers: 401 `admin-required` without a valid token, 403 `role-required`, 403 `second-factor-required`, 503 `identity-unavailable` when the keys cannot be fetched and none are cached. `/auth/me` reports the two 403 reasons as `denied` and answers 503 like the admin routes; `keycloak` says whether this login is on.
- Keys come from `<internal URL>/protocol/openid-connect/certs`, are cached for 10 minutes, and fetched again for an unknown key ID, at most every 10 seconds. Known keys keep working while Keycloak is down. Public routes, `/live`, and `/ready` never ask for them.
- CSRF: the gate's cookie is `SameSite=Lax`. The gate refuses writes that do not name the site's own origin, `require_same_origin` checks them again, and with a token `require_admin` also refuses reads that another site started (`Sec-Fetch-Site`), as `SameSite=Strict` does for the password cookie.
- The server stores nothing about the person: there is one admin, and reviews have no author field.

## Slugs

- `reviews.slug` is unique and not null (revision 0002 backfills existing rows, oldest first). The base is `slug_base(tech.artist or artist_query, tech.title or album_query)`: casefold, Cyrillic and a few Latin letters transliterated, other accents stripped by NFKD, `&` → `and`, every other run of characters → `-`, at most 80 characters, `review` when nothing is left (`GB — Herzsprung` → `gb-herzsprung`). A taken base gets the lowest free suffix from `-2`.
- `assign_slug` runs on create, update, a completed lookup, and a tech reset. It keeps the slug while it still belongs to the base (`x` or `x-<n>`), and never changes the slug of a published or archive review; the importer fixes archive slugs.
- `taken_slugs` takes a transaction-level advisory lock (`SLUG_LOCK`), so concurrent transactions cannot choose the same slug. Call `assign_slug` before any write in the transaction; a row lock taken earlier can deadlock with another holder.
- `app.tools.migrate_sqlite` fills `slug` the same way when it copies the SQLite `0006` schema (`DERIVED` columns are not read from the source).

## Public read API

Everything under `/api/v1/public/` is anonymous and read-only, and shows `status="published"` and `status="archive"` reviews; drafts, scheduled, and missed reviews answer 404 exactly as unknown slugs. Archive cards are described in the [archive guide](archive.md).

| Route | Answer |
| --- | --- |
| `GET /public/reviews?q=&tags=&tags=&decade=&year=&sort=newest\|year\|az&cursor=&limit=` | `{items: [card], total, next_cursor, facets: {tags, decades, years}}` |
| `GET /public/reviews/{slug}` | card + `body {text, entities}` (author's text without the tech part, rendered as for Telegram), `posts [{vk_id, url, published_at, signature, body}]` for archive cards, `links [{name, url}]` (enabled slots and extras), `albums [{service, url}]`; an old review ID answers 308 to `/api/v1/public/reviews/<slug>` |
| `GET /public/reviews/{slug}/related` | `{groups: [{kind: artist\|label\|tags, reviews: [card]}]}`, at most 6 per group, no review twice, empty groups left out; the tags group needs at least `UYEPRESS_READER__SHARED_TAGS_MIN` shared hashtags (default 3) |
| `GET /public/reviews/{slug}/dossier` | the uyedig dossier without `errors`, `metrics`, `query`, and identity `external_ids`/`discrepancies` |
| `GET /public/reviews/{slug}/albums/{spotify\|bandcamp}/tracks` | `AlbumTracks` of the review's own album link (as the admin player finds it); no arbitrary URLs, no `refresh` |
| `GET /public/reviews/{slug}/albums/{service}/tracks/{track_id}/stream` | `{url}`, `no-store` |
| `GET /public/spotify-client` | `{client_id}` |
| `GET /public/covers/{id}/image`, `/thumbnail` | JPEG of a cover that a visible review has selected |
| `GET /public/meta?path=` | `text/html` `<head>` fragment |

- A card: `id, slug, path, artist, title, year, label, tags, cover {id, width, height, image_url, thumbnail_url}, published_at (nullable for archive), status (published or archive), vk_url, channel_title, telegram_url`.
- Filters: `q` matches every word against artist, title, and label; `tags` must all match (case-insensitive, `#` optional); `decade` is a multiple of 10. Facets count the filtered list; decades ignore the decade and year filters and years ignore the year filter, so siblings stay selectable.
- Sorts: `newest` (publication time; undated archive cards last), `year` (newest year, no year last), `az` (artist, then title). The cursor is the opaque sort key of the last item, with the id as the secondary key; a foreign or malformed one answers 422.
- The list and related groups are filtered in memory over the cards of all visible reviews, which suits a few thousand reviews. `PublishedReviews.card_sources()` selects only card columns: one query for reviews with their cover and archive card, one for the links and dates of source posts, and one for publications (plus their channels). It never reads review or post bodies or `tech_auto`; keep it that way when adding a card field.
- `card_of` is the only place with card rules. The list passes it `CardSource` values, and a single review from `find()` is converted by `card_source`. `source_url` (`services/reviews.py`) chooses the VK link for both.
- Caching: public JSON and the meta fragment send `Cache-Control: public, max-age=60, stale-while-revalidate=300`; public covers `public, max-age=31536000, immutable`; admin covers `private, ...immutable`. `RequestMiddleware` adds `no-store` to every response that sets no policy (admin JSON, errors, 404s, auth).

## Link previews

- nginx SSI in the client image includes `/api/v1/public/meta?path=$request_uri`. `path` is parsed leniently: anything from `?` or `#` is dropped, extra query parameters are ignored, and the route never answers 4xx or 5xx (a failing database logs `meta_lookup_failed` and returns the defaults).
- `/reviews/<slug>` (or an old review ID) of a visible review: `<title>Artist — Title · uyepress</title>`, the description from the first 200 characters of the text (else artist, title, year, label), canonical and `og:url` `{UYEPRESS_PUBLIC_BASE_URL}/reviews/<slug>`, `og:type=article`, `og:image` (absolute public cover URL, with width and height), `twitter:card=summary_large_image`.
- Anything else: title `uyepress` (`About · uyepress` for `/about`), `UYEPRESS_SITE_DESCRIPTION`, canonical `/` or `/about`, `og:type=website`, `twitter:card=summary`. Every value is HTML-escaped.

## Telegram site link

`PublishingService` gets `site_url=settings.site_link_base_url`: `UYEPRESS_PUBLIC_BASE_URL`, or none when its host is loopback (`localhost`, `127.0.0.1`, `::1`, `*.localhost`), because Telegram cannot open such links. With it, every render, preview with a `review_id`, publish, test send, scheduled send, and update appends `uyepress` → `<base>/reviews/<slug>` as the last link; see the [Telegram guide](../../../../docs/agents/telegram.md).

## Multi-release archive details

The public detail includes an ordered `parts` array for bundles, with catalog identity and
public cover and thumbnail URLs. The detail header shows all the part covers together.
Lists, related cards, and link previews use the main cover selection, which comes from
the first part. Public cover routes also serve other covers referenced by visible archive
parts.

`GET /api/v1/public/reviews/{slug}/part-references` returns the public dossier of each
part in order. A part without a confirmed match has a null dossier. The reader shows the
identities under part headings and combines repeated tags and links, counting a source
once per part. Bundles return no playable albums and their track and stream routes answer
404.
