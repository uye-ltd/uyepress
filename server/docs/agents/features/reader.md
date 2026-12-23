# Public reader and admin login

Read alongside the layer guides when changing the public read API, link previews, slugs, or the admin login. The product plan is [docs/plans/public-reader.md](../../../../docs/plans/public-reader.md).

## Modules

| Module | Holds |
| --- | --- |
| `src/app/services/slugs.py` | `slugify`, `slug_base`, `unique_slug`, `belongs_to` |
| `src/app/services/identity.py` | `authorize_admin`, the `IdentityVerifier` port, and the 401 and 403 errors |
| `src/app/services/reader.py` | `ReaderService`, the `PublishedReviews` port, cards, filters, facets, cursors, and related groups |
| `src/app/infra/keycloak.py` | `KeycloakVerifier`, `SigningKeys` |
| `src/app/infra/reader.py` | `SqlPublishedReviews`: visible reviews (`published` and `archive`) |
| `src/app/api/dependencies/auth.py` | `authenticate_admin`, `require_admin`, `require_same_origin` |
| `src/app/api/v1/auth.py`, `public.py`, `meta.py` | Routes and the `<head>` fragment |

## Login through Keycloak

The only login. Without `UYEPRESS_KEYCLOAK__ISSUER` and `UYEPRESS_KEYCLOAK__INTERNAL_URL` the server starts, logs `admin_login_disabled`, and answers 401 on every admin route; with only one of them it does not start. [uye-gate](https://github.com/uye-ltd/uye-gate) signs people in, keeps their tokens, and adds `Authorization: Bearer <access token>` to `/api/` requests; the realm side is in the README of [infra-keycloak](https://github.com/uye-ltd/infra-keycloak), "uyepress" and "Levels".

- `require_admin` guards every route except `/live`, `/ready`, `/api/v1/auth/*`, and `/api/v1/public/*`: `app/api/v1/__init__.py` includes the admin routers under one router with that dependency. `tests/api/test_auth.py` calls every other OpenAPI operation without a token and expects 401.
- The server verifies every token itself: RS256 only, `iss`, `aud` contains `uyepress-api`, `azp` is `uyepress`, `typ` is `Bearer`, not expired (30 s of skew). `roles` must contain `admin`, and `acr` must be the string `"2"`: a login with a passkey, or with a password and a second factor.
- Answers: 401 `admin-required` without a valid token, 403 `role-required`, 403 `second-factor-required`, 503 `identity-unavailable` when the keys cannot be fetched and none are cached. `GET /auth/me` answers `{admin, denied, keycloak}`: it reports the two 403 reasons as `denied` and answers 503 like the admin routes; `keycloak` says whether the login is on.
- Keys come from `<internal URL>/protocol/openid-connect/certs`, are cached for 10 minutes, and fetched again for an unknown key ID, at most every 10 seconds. Known keys keep working while Keycloak is down. Public routes, `/live`, and `/ready` never ask for them.
- CSRF: the gate's cookie is `SameSite=Lax`. The gate refuses writes that do not name the site's own origin. `require_same_origin` checks unsafe methods again and answers 403 to an `Origin` whose host is not the request `Host`, the host of `UYEPRESS_PUBLIC_BASE_URL`, or a CORS origin. `require_admin` refuses every request that another site started (`Sec-Fetch-Site: cross-site` or `same-site`), reads included. Requests without these headers (curl, tests) pass.
- The server stores nothing about the person: there is one admin, and reviews have no author field.
- `UYEPRESS_LOCAL_ADMIN=true` makes every request the admin's for local development and e2e; the checks against other sites stay. The server does not start with it in production or beside the Keycloak settings.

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
