# Architecture

The source follows [Feature-Sliced Design](https://feature-sliced.design/) (FSD 2.1). Domain code depends on ports, and the composition root in `app` binds the ports to adapters, as in a clean architecture.

## Layers

A layer may import only the layers below it. Inside a layer, a slice cannot import another slice.

The one exception is entities: when one entity needs another (an order shows its customer), the provider exposes a separate public API for that consumer in `entities/<provider>/@x/<consumer>.ts`, and the consumer imports `@/entities/<provider>/@x/<consumer>`. Export only what the consumer needs, and prefer composing entities in a higher layer.

| Layer    | Location                  | Responsibility                                                                       | May import                          |
| -------- | ------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------- |
| App      | `src/app/`                | Entry point, composition root, router, layouts, global styles                        | All layers                          |
| Pages    | `src/pages/<page>/`       | Route screens composed from widgets and features                                     | Widgets, features, entities, shared |
| Widgets  | `src/widgets/<widget>/`   | Self-contained UI blocks, for example a list with its actions                        | Features, entities, shared          |
| Features | `src/features/<feature>/` | User interactions: forms, mutations, toggles                                         | Entities, shared                    |
| Entities | `src/entities/<entity>/`  | Domain model, repository port, HTTP adapter, query options, entity UI                | Shared                              |
| Shared   | `src/shared/<segment>/`   | Infrastructure without business knowledge: API client, config, logger, UI kit, mocks | Shared                              |

Slices use the standard segments: `ui` (components and styles), `model` (types, state, hooks, query options), `api` (adapters for remote data), `lib` (helpers). Each slice exposes its public API through `index.ts`, and every other module imports from it, for example `@/entities/review`.

`shared` has no slices. Each segment (`api`, `config`, `ui`, `mocks`, `mock-worker`) and each `shared/lib/<name>` has its own `index.ts`.

## Enforcement

| Check                                      | Command          | What it enforces                                                                                                                                                            |
| ------------------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eslint-plugin-boundaries`                 | `pnpm lint`      | Layer direction, no cross-slice imports except entity `@x`, imports only through `index.ts`, packages per layer                                                             |
| `no-restricted-imports`                    | `pnpm lint`      | No deep imports such as `@/entities/review/model/review`                                                                                                                    |
| `import-x`                                 | `pnpm lint`      | No cycles, no undeclared or transitive packages, top-level `import type`, named exports only, import order (packages, `@/`, parent, sibling, CSS module last; names sorted) |
| `react-refresh`                            | `pnpm lint`      | `.tsx` modules export only components, so Fast Refresh keeps state                                                                                                          |
| `check-file`                               | `pnpm lint`      | Kebab-case file and folder names in `src`, `tests`, and `scripts` (CSS modules included; `@x` allowed)                                                                      |
| Steiger (`@feature-sliced/steiger-plugin`) | `pnpm lint:arch` | FSD conventions: public APIs, segment names, layer structure                                                                                                                |
| Stylelint                                  | `pnpm lint:css`  | Design tokens for colors, spacing, radii, type, weights, opacity, and z-index; no `!important` or `.parent button` selectors; camelCase class names                         |
| knip                                       | `pnpm lint:dead` | No unused files, exports, or dependencies (`knip.json`)                                                                                                                     |

Package restrictions:

| Package                   | Allowed in                                  |
| ------------------------- | ------------------------------------------- |
| `@tanstack/react-router`  | `app`, `pages`                              |
| Router and Query devtools | `app` (development builds only)             |
| `msw`                     | `shared/mocks`, `shared/mock-worker`, tests |
| `zustand`                 | `model` segments                            |
| `@hey-api/*`              | `shared/api`                                |

## Ports and adapters

An entity follows this layout (`pnpm gen` scaffolds it):

```
entities/<entity>/
  model/<entity>.ts                 domain type and errors (<Entity>NotFoundError)
  model/repository.ts               <Entity>Repository port
  model/repository-context.ts       <Entity>RepositoryProvider, use<Entity>Repository()
  model/queries.ts                  <entity>Keys, <entity>Queries (TanStack Query options)
  api/http-<entity>-repository.ts   createHttp<Entity>Repository(client): the HTTP adapter
  ui/<entity>-card.tsx              presentational component
  index.ts                          public API
```

- Features and widgets read the port with `use<Entity>Repository()` and never see HTTP types.
- The adapter is the only code that calls the generated SDK. It maps `404` responses to `<Entity>NotFoundError`.
- `app/composition/dependencies.ts` builds the API client (`AppDependencies.apiClient`) and the repositories. `AppProviders` puts them into context.
- Tests swap in an in-memory fake from `tests/support/<entity>.ts`. `describe<Entity>RepositoryContract()` runs the same behavior suite against the fake and against the HTTP adapter with MSW handlers, so the fake cannot drift from the real adapter.

## State

| Kind         | Tool                                    | Where                                                                                |
| ------------ | --------------------------------------- | ------------------------------------------------------------------------------------ |
| Server state | TanStack Query                          | Query options in `entities/*/model`, mutations in `features/*/model`                 |
| URL state    | TanStack Router (params, search params) | Route definitions in `app/router`                                                    |
| Client state | Zustand                                 | Stores in `model` segments, for example `features/toggle-theme/model/theme-store.ts` |

Do not copy server data into Zustand. Invalidate query keys after a mutation (`<entity>Keys.all`).

## API client

`openapi/openapi.json` is the contract, exported from the server by `pnpm api:export` (`uv run --project ../server python -m app.openapi`; Prettier ignores the file). `pnpm api:generate` exports it and runs `@hey-api/openapi-ts` into `src/shared/api/generated/`, producing types, an SDK, and Zod schemas. The SDK validates responses at runtime. The schema and generated code are committed, and CI fails when either is out of date: `pnpm api:check` exports the schema and generates the client into a temporary directory and compares both, without touching the committed files.

`createApiClient()` in `shared/api` adds an `X-Request-ID` header to every request. It throws error responses as `ApiError`, which carries RFC 9457 problem details, and failed `fetch` calls as `NetworkError`. Response validation errors are rethrown unchanged. `getErrorMessage()` turns any of them into text for the user; never render `error.message` directly.

The contract comes from the uyepress FastAPI server: reviews, dossiers, tag suggestions, tech-field reset, covers, rendering, publishing, channel settings, album track lists, admin sign-in (`/auth`), and the anonymous public read API (`/public`) under `/api/v1`, plus `/live` and `/ready`. MSW handlers in `shared/mocks` implement the contract; any other `/api/*` request gets a `404` problem response.

## Review workspace

| Slice                                                                        | Role                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `entities/review`, `entities/dossier`, `entities/cover`                      | Types from the generated API, repository ports with HTTP adapters, query options; `ReviewListItem`, `CoverThumbnail`, `CoverSleeve`, `FactRow`, `FactList`, `SourceList` |
| `features/create-review`, `delete-review`                                    | Artist and album form (also in a dialog); delete with confirmation                                                                                                       |
| `features/edit-review-body`                                                  | TipTap editor limited to the body contract below, with toolbar, link dialog, and shortcuts                                                                               |
| `features/edit-tech-part`                                                    | Artist, album, year, label, hashtags with suggestions, link slots, per-field "Reset" to the dossier value (`tech_auto`)                                                  |
| `features/pick-cover`, `refresh-lookup`, `autosave-review`                   | Fullscreen cover viewer (paging, zoom, choice, upload by button or drop); automatic lookup, retry mutation and `useLookupSync`; background saving of drafts              |
| `widgets/review-sidebar`, `review-editor`, `reference-panel`, `post-preview` | Review list with search and filter; the editor column; the dossier in tabs; the rendered post preview                                                                    |
| `features/toggle-theme`                                                      | Light/dark theme switch and the stored theme applied at startup                                                                                                          |
| `entities/playback`, `widgets/album-player`                                  | Album track lists, the playback port with Spotify and Bandcamp adapters; the player beside the post preview (see Album player)                                           |

Layout: the admin lives under `/admin` (`app/layouts/admin-layout.tsx`, the admin top bar over `workspace-layout.tsx`) with `/admin`, `/admin/reviews/$reviewId`, and `/admin/settings`. It keeps the sidebar and `ReviewDraftProvider` mounted while reviews switch. `pages/review` renders the editor and a side panel with Preview and Reference tabs. Preview is selected by default and the editor header keeps the counter visible.

Side panel: the page grid is the editor (`1fr`) and the side panel, which is exactly `--post-column-width` + `--player-column-width` + the divider wide (both tokens in `tokens.css`). The panel is as tall as its content, up to the workspace. The Preview tab puts the post (in a `ScrollRegion`) beside the player, with a border between them. The panel is a container (`side-panel`): at `36rem` or narrower the player moves under the post and its track list holds at most eight rows. Below `72rem` the editor and the panel stack.

Body contract: the server accepts `doc` → `paragraph | blockquote(paragraph+)`, inline `text` and `hardBreak`, and marks `bold`, `italic`, `underline`, `strike`, `code`, `spoiler`, `link` (`attrs.href` only). `createBodyExtensions()` limits the schema to it and `toReviewBody()` strips editor-only attributes. Shortcuts follow Telegram: ⌘B, ⌘I, ⌘U, ⌘⇧X strike, ⌘⇧P (or ⌘⇧S) spoiler, ⌘E monospace, ⌘K link, ⌘⇧B quote.

Autosave: `useDraftStore` (Zustand) keeps a local draft of each opened review's body, tech part, and post mode for the session. `createDraftSaver()` debounces `PATCH` requests by 800 ms, sends one request per review at a time with only the changed fields, and keeps edits made during a request for the next one. It saves at once when another review opens, when the workspace unmounts, and as `keepalive` requests when the page is hidden or closed. On that exit it does not wait for a request in flight: it sends the pending fields together with those in flight, and only the newest request updates the draft; if the server answers show that it handled them in the wrong order, the fields are sent again. Closing the page with unsaved edits asks for confirmation. Edits that an ended session left unsaved are saved when the workspace opens again; `keepDrafts()` and `restoreDrafts()` carry them in `sessionStorage` through a sign-in that leaves the page. A save that fails for a transient reason is retried after 2 s, doubling up to a minute, and at once when the connection returns; other failures wait for the next edit or "Retry". A draft takes server data only when no save is in flight and the server's `updated_at` is newer, and never a field with a pending edit, so a lookup fills in the tech part while the body is being typed; the body editor remounts only if the body itself changed. From the response to a save it takes the fields that were neither sent nor edited since, so a lookup that finished meanwhile is not overwritten; sent fields stay as typed. The tech part is read-only while a lookup runs, because the lookup rewrites unedited fields. Deleting a review discards its draft (`discard`), and a save that answers "not found" drops it too, so it never blocks closing the page. Writes put the server's review in the cache through `cacheReview`, which first cancels a read still in flight so it cannot overwrite the write. It also rewrites the review's row in the cached lists and moves it to its place, so a save does not read the list again. A list is read again when it lacks a review no list holds yet, when the artist, album, or status changes under a search or status filter, or when its own read was in flight or it was already invalidated. Cover selection and upload are immediate mutations.

Lookup: review queries poll every 1.5 s while `lookup_status` is `pending` or `running`; `useLookupSync` refreshes the dossier, covers, and tag suggestions when it finishes. A scheduled review's query is read again when its time comes and then every 5 s for up to 10 minutes; `useStatusSync` refreshes the lists once it turns published or missed. `useAutoLookup` (called by the review editor) starts a lookup in the background once per review per session, when the last one failed or the dossier is older than seven days; it skips active lookups and unreadable dossiers and ignores failures (the lookup status shows them). The Reference panel shows a failed lookup with "Retry", and a missing dossier with "Look up". The MSW mocks simulate the lookup (`createReviewsDb({ lookupDelayMs })`), fail it for artists named "fail", and seed `SAMPLE_REVIEWS` (two drafts and published ones) when `APP_ENABLE_MOCKS=true`.

Publishing: `useRenderedPost` debounces the current draft (with its `review_id`, so the render ends with the site link as the sent post does) and shares the server render between the preview and header counter. Publishing actions require a current render with no blocking problems and flush draft edits before sending. The publish and test dialogs stay open while a send runs, so a failure is always shown; a rejected action rereads the review and the lists. `entities/channel` owns the channel port. `features/manage-channels` edits and checks channels from Settings, and `features/publish-review` handles publish, schedule, test send, and update.

## Public reader and sign-in

| Slice                                                     | Role                                                                                                                                                                                                                             |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `entities/published-review`                               | Published reviews from `/api/v1/public`: list pages with facets (infinite query), a review by slug (an old ID answers through the server's 308), related groups, album tracks and streams; `PublishedReviewItem`, filter helpers |
| `entities/session`                                        | `GET /auth/me`, sign-in, sign-out; `useSession()`, `useIsAdmin()`                                                                                                                                                                |
| `features/sign-in`, `sign-out`                            | Link to the sign-in through Keycloak, password form; the `Sign out` button                                                                                                                                                       |
| `widgets/reader-sidebar`, `review-reader`, `reader-panel` | The list with search, order, tags, decades and years; the review with `More like this` and the neighbours; `Listen · Reference`                                                                                                  |
| `pages/reader`, `about`, `login`                          | Route screens                                                                                                                                                                                                                    |

Routes: a pathless `site` layout (`app/layouts/site-layout.tsx`, the public top bar) holds the pathless `reader` route (`/` and `/reviews/$slug`, so the list stays mounted while reviews switch), `/about`, `/admin/login`, and the catch-all. The reader's filters are search params (`q`, `tags` comma-separated, `decade`, `year`, `sort`), so a filtered list can be shared; `/` shows the newest published review. When a review answers under another slug (an old ID link), the reader replaces the address with `/reviews/<slug>`.

Admin access: the `/admin` route's `beforeLoad` reads `auth/me` and redirects to `/admin/login?next=<page>`; the sign-in page opens `next` (only `/admin…` paths) afterwards and skips itself for a signed-in admin. While the admin is mounted, any query or mutation that fails with 401, or with 403 because the account lost its access, marks the session signed out and opens the sign-in page (`use-sign-in-on-unauthorized.ts`). `Admin` in the site's top bar and `Edit` on a review show only for the admin; the admin bar has `View site`, or `Open public page` on a published review, and `Sign out`.

Sign-in through Keycloak: a gateway in front of the API owns `/auth/login` and `/auth/logout` on the page origin and adds the access token to `/api` requests, so the client never sees a token.

- The sign-in page offers it when `auth/me` says `keycloak: true`, or when `auth/me` cannot be read. The password form stays beside it. The switch is therefore the server's `UYEPRESS_KEYCLOAK__*` settings; the client has none, and local development without them has only the password.
- It starts only from the link on the sign-in page, never by itself, so no failure can loop. A failed sign-in returns to `/?login_error=denied|expired|failed|unavailable`, which opens the sign-in page with an explanation.
- `/auth/*` reaches the client only when no gateway answers there. It leads back to the sign-in page as `unavailable`, where the password still works.
- `auth/me` names the reason in `denied` when the account is signed in but not let in. The page explains it and offers only `Sign out`, because the server ignores the password session while the gateway sends a token.
- `Sign out` ends the password session and, with `keycloak: true`, the gateway's.
- When `auth/me` fails, the public site works as for any visitor and logs a warning. `/admin` shows an error with a retry.

Mocks: `createHandlers(db, baseUrl, publishing, auth)` answers 401 on admin routes without the mock session, like `require_admin`; tests start signed in, and the browser mocks keep the session in `sessionStorage` (password `admin`, `MOCK_ADMIN_PASSWORD`); the mock worker also answers `/auth/login` like the gateway: every sign-in succeeds. `SAMPLE_REVIEWS` seeds two drafts and published reviews; public routes read published ones from the same storage, and an old ID answers the review itself.

## Album player

`entities/playback` holds everything about playing an album; `widgets/album-player` draws it.

- Tracks come from `GET /albums/tracks` through `AlbumRepository` (`albumQueries`). The Spotify client ID comes from `GET /albums/spotify-client`; the secret never reaches the browser.
- `PlaybackAdapter` is the port of one service (`start`, `release`, optional `signIn`). `createSpotifyAdapter` (Web Playback SDK, loaded on the first start; the whole album is started with `context_uri` and `offset`, so Spotify moves to the next track itself) and `createBandcampAdapter` (an audio element; stream URLs are fetched just before a track starts, because they expire) are bound in `app/composition/dependencies.ts` and provided by `PlaybackAdaptersProvider`.
- `createAlbumPlayback(adapters)` is the engine: a Zustand store (`PlaybackState`) with `play`, `toggle`, `skip`, `seek`, `stop`, and `release`. Every start or stop takes a new generation number. The `StartContext` an adapter receives reports progress, track changes, the end, and errors only while its generation is current, and `attach` stops a session that was superseded while it was starting. A late report from an old track cannot change the state.
- Sign-in is a second port, `PlaybackSignIn` (`state`, `obstacle`, `start`). `useSignInState()` reads it; a service without sign-in counts as signed in. `createSpotifySession` implements it with PKCE: the code verifier and state wait in `sessionStorage`, and the tokens are kept in `localStorage` so that tabs share them. Refreshing runs inside a Web Lock (`navigator.locks`) named by the token key, because a refresh spends the refresh token of every tab. The `storage` event keeps the sign-in state of all tabs equal.
- Spotify returns to `/` with `?code` or `?error`. `takeSpotifyRedirect()` runs first in `app/main.tsx`, before the router reads the address: it removes the parameters, goes back to the review the user left, and hands the outcome to `createDependencies`, which calls `spotifySession.complete()`. The code is therefore used once and never shown in the address.
- `useConnect()` calls `useSaveDrafts()` before `signIn.start()` leaves the page, and refuses to leave when an edit is not saved.
- `PublishedAlbumPlayerProvider` (mounted by `pages/reader` around the reader panel, one per review) is the same player for a published review: an `AlbumRepository` over the public routes of its slug, a Bandcamp adapter bound to it, the app's Spotify adapter (the client ID comes from the public route), no track refresh, and sign-in without saving drafts.
- `AlbumPlayerProvider` is mounted in `pages/review` above `Tabs`, so the music goes on when the Reference tab is open. `useReviewPlayer(reviewId)` creates one player per review: it stops when another review opens, or when the link of the playing album is gone, and stops on unmount. The app owns the shared adapters, so switching reviews keeps the Spotify device connected.
- The player reads album links from the draft through `useDraftTech` (with the loaded review as the fallback), not from the saved review, so a link typed in the tech part is playable before autosave sends it. Changes are debounced by 700 ms to keep a half-typed URL from being requested. A link that appears while another service plays does not take over.
- Position changes every second, so only `SeekBar` and the time labels subscribe to `position` through `usePlaybackState(playback, selector)`. Other components select `status`, `trackId`, or `album`, and do not render on each tick.

## Errors and logging

- Invalid or missing runtime configuration (`/config.js`, rendered in production by the nginx entrypoint from `APP_*` variables) stops startup and shows the message on the page.
- Route render errors show `RouteError` and are logged. Uncaught render errors go to the logger through `createRoot` options.
- Queries retry once, and only after transient failures (`isTransientError()`: no response, `408`, `429`, or `5xx`). Failed queries and mutations are logged by the query client caches. Forms show mutation failures inline. Other actions report them with `useToast()` from `shared/ui`, whose `ToastProvider` is mounted in `AppProviders`.
- `shared/lib/logger` defines the `Logger` port, with console, JSON, and no-op implementations. To send logs to an error-tracking service, implement the port and wire it in `app/main.tsx`.
- Web Vitals are reported through the logger at `debug` level (`APP_LOG_LEVEL=debug` shows them).

## Adding code

Generate the structure with `pnpm gen` (plop), then fill it in. Each layer gets a starting point that passes `pnpm check`, with tests in `tests/unit/<layer>/<slice>/`. Typecheck, ESLint, Stylelint, Steiger, and the generated tests pass at once; knip reports the new slice as unused until something imports it, and an entity's `index.ts` may need `eslint --fix` to sort its exports:

| Layer      | Generated                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| `entities` | Type, repository port with provider and hook, query keys and options, a card component, and their tests |
| `features` | A `useMutation` hook and a button that runs it and shows failures with `getErrorMessage()`              |
| `widgets`  | A component                                                                                             |
| `pages`    | A `<name>-page` component with its `h1`                                                                 |
| shared UI  | A component exported from `@/shared/ui`                                                                 |

1. Put domain types, the port, and query options in `entities/<name>/model`, and the adapter in `entities/<name>/api`. Add it to the composition root.
2. Put interactions in `features/<verb>-<noun>/` and composite blocks in `widgets/<name>/`.
3. Add the page in `pages/<name>/` and register the route in `app/router/router.tsx` with a `head` title. Use `lazyRouteComponent` for pages that are not needed on first load. To fetch in parallel with the page chunk, prefetch the entity's query options in the route `loader` and swallow errors, so the widget shows them. The router context is `AppDependencies`, so a loader reads `context.<name>Repository` without extra wiring.
4. Export only what other layers need from `index.ts`.
