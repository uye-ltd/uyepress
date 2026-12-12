# Plan: public reader for many users

## Goal

Let readers read reviews in the app, not only in Telegram. The current workspace becomes the admin. The clickable mockup is at https://claude.ai/artifact/HcPqq4dpVGQzur8P6nB4xB.

## Agreed decisions

- Readers are anonymous and read-only. Only the admin signs in.
- One site: public routes live on `/` and the current workspace moves to `/admin`. A signed-in admin sees `Admin` in the top bar and `Edit` on a review. The admin pages offer `View site` and `Open public page`.
- Desktop comes first. Below `72rem` the columns stack.
- Only published reviews are public.

## Layout

There are three columns, with the structure and design system of the admin ([Design system](../agents/design-system.md)).

### Top bar

`uyepress`, `Reviews`, `About`, and the theme switch. `Admin` appears only for the admin.

### Left column: reviews

- The panel title shows the review count instead of `New review`.
- Search.
- Sort with `Newest · Year · A–Z` in a stretched `SegmentedControl`.
- The top eight hashtags in a `ToggleGrid` with counts, plus `Show all`.
- Decade chips; choosing a decade reveals its years.
- Active filters as removable chips, plus `Clear`.
- A list of `review-list-item`; the tab shows the publication date instead of the status.
- Narrow screens: search and a `Filters (n)` button, and the list becomes a grid of cards (`repeat(auto-fill, minmax(15rem, 1fr))`).

### Centre: the review

- The black spine header holds:
  - `CoverSleeve` with one cover, without a counter, not clickable;
  - `PUBLISHED <date> · <channel>`;
  - the record in three lines at `--font-size-2xl`;
  - `Open in Telegram` and `Copy link`, plus `Edit` for the admin.
- The body panel at `--font-size-lg`: hashtags as chips that toggle the filter, then the link slots.
- `More like this`: the same artist, the same label, and shared tags. Empty groups are hidden.
- `← Previous / Next →`, in the order of the current list.

### Right column: `Listen · Reference`

- **Listen**: the chosen cover at full width. A click opens a fullscreen viewer with only that cover and the record, closed with `Close` or Esc. Below it is the album player as in the admin: transport and service in one row (split under `19.5rem`), then the seek bar, then the tracks.
- **Reference**: secondary tabs with counts; empty tabs are hidden, and sources appear as chips under each fact.
  - Overview: artist, title, date, label, country, format, genres, tracks. No discrepancies, no external IDs.
  - Tags: genre, style, mood, and descriptor, with weights. Read-only.
  - Credits: role and name, with the track scope.
  - Related: members and projects, similar artists, remixes and samples, other versions.
  - Texts: the label's text, the wiki, and reviews elsewhere with author, date, rating, an excerpt, and `Read ↗`. Review links without text appear as rows.
  - Links.

  There are no Metrics and no Errors tabs.

## Backend work

- A public read API under `/api/v1/public/…`:
  - a list of published reviews only, with `q`, `tags`, `decade`, `year`, `sort`, and cursor pagination, plus tag and decade facets with counts;
  - review detail;
  - related reviews;
  - the rendered body;
  - playback;
  - a public subset of the dossier without `errors`, `metrics`, `discrepancies`, and `external_ids`.
- Admin auth: every existing endpoint requires an admin session and public endpoints do not. The session is a cookie, on the same origin through the proxy.
- Caching headers on public endpoints, and rate limiting for anonymous traffic.

## Frontend work

- Router: a public layout with routes `/` and `/reviews/$id`, and the workspace moved under `/admin`.
- A new page `pages/reader` and new widgets `reader-sidebar`, `review-reader`, and `reader-panel`.
- Reuse `review-list-item`, `CoverSleeve`, `FactList`, `FactRow`, `SourceList`, `album-player`, `Tabs`, `ToggleGrid`, and `Chip`.
- Add role tokens only when needed, and describe new components in the [Design system](../agents/design-system.md).

## Open questions

1. Home `/`: the latest review, as in the mockup, or a short channel intro with the latest reviews.
2. The content of the `About` page.
3. Readable URLs such as `/reviews/gb-herzsprung`, for Telegram and search.
4. A link to the site page in each Telegram post.
5. The admin sign-in method: password, Telegram Login, or passkey.
6. Link previews and search: an SPA has no per-review `og:` tags, so Telegram previews and crawlers see an empty page. Server-render `<head>` for `/reviews/…`, or prerender.
7. Scale: SQLite (`aiosqlite`) and the in-process scheduler fit a single instance. More instances need Postgres and a single scheduler.
8. A scrollable feed page: asked about, postponed.
9. Whether to split the repository before or after this work: see [the split plan](repo-split.md).
