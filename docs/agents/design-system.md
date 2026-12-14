# Design system

The look of the client: a dense record catalogue made of sleeves, labels and index cards. Rules for writing it in code are in [Styling](styling.md). Values live in [`tokens.css`](../../client/src/app/styles/tokens.css); this guide gives their meaning.

## Principles

- Flat. Depth comes from outlines and color blocks, never from shadows or gradients.
- Outlined. Every panel, control and cell has a `--border` line; `--border-dashed` marks something that can be added.
- Dense. The basic gap is `--space-2`, controls are `--control-height` tall, and corners are `--radius`.
- One typeface. Everything except the Telegram preview uses `--font-base`. Hierarchy comes from size, weight and small capitals.
- Content first. Rare actions are icons; frequent ones are labelled buttons.

## Color roles

| Role              | Tokens                                              | Use                                                             |
| ----------------- | --------------------------------------------------- | --------------------------------------------------------------- |
| Ground            | `--color-bg`                                        | The page behind the panels and the top bar; the cover viewer |
| Panel             | `--color-surface`                                   | Panels and cards                                                |
| Control           | `--color-control`                                   | Secondary buttons and unselected segments, tabs and toggles     |
| Field             | `--color-field`                                     | Anything typed into, and chips                                  |
| Ink and lines     | `--color-text`, `--color-text-muted`, `--color-border` | Text and outlines; `--color-border-addable` colors the dashed ones |
| Action            | `--color-primary` and its `-hover`, `-contrast`     | The main button, the selected segment, tab or card              |
| Link              | `--color-link`                                      | Links and other accents drawn in the action color without a fill |
| Destructive fill  | `--color-danger-fill` and its `-hover`, `--color-danger-contrast` | The `danger` button                            |
| Highlight         | `--color-highlight`, `-contrast`                    | Marks that must be noticed: chosen cover, disagreement. The same in both themes          |
| Spine             | `--color-spine`, `-text`, `-muted`, `-hover`, `-warning`, `-danger` | Black blocks: the review header. Text on them uses these colors, never the themed ones; `-muted` for secondary text such as the publication date |
| Status            | `--color-danger`, `-success`, `-warning`, `-info`   | Outcomes, always with text or an icon                           |
| Telegram          | `--tg-*`                                            | The post preview only                                           |

- Highlight and spine colors are the same in both themes. The rest switch with `light-dark()`.
- The dark theme keeps the ink of the light one: outlines are near black in both, darker than everything they enclose. Graphite panels lie on a blue ground, the action color is the yellow with black text. Dark outlines stay below 3:1 against the panel on purpose, so fields and controls are also filled lighter than the panel, and dashed outlines are light.
- The review status badge uses `--color-status-fill` and `-text`: filled with yellow in the light theme, only outlined in the dark one, where a yellow fill means an action.
- At most one primary button is visible per panel or dialog. Dialog buttons run from the quietest to the main one: `secondary` actions, `Cancel`, then the primary (or `danger`) button on the right.
- Selection uses the action color with its contrast color, never color alone: the state is also in `aria-*` or text.

## Type

| Token                                 | Use                                             |
| ------------------------------------- | ----------------------------------------------- |
| `--font-size-2xl`                     | The review title and the cover counter          |
| `--font-size-xl`                      | Titles of dialogs, pages and the viewer         |
| `--font-size-lg`                      | Panel titles and the review body                |
| `--font-size-md`                      | Base text and field values                      |
| `--font-size-sm`                      | Buttons, chips, secondary text                  |
| `--font-size-xs`                      | Small capitals: field labels, statuses, sources |

- Panel titles and field labels are uppercase, `--weight-strong`, `--tracking-caps`.
- Nothing is smaller than `--font-size-xs`.
- A record is written like in the Telegram post, in three lines of equal weight and natural case: `Artist`, `Album, Year`, `(Label)`.

## Layout

- The reader (`/`, `/reviews/<slug>`) has three columns too: reviews with filters (`--sidebar-width`), the review, and `Listen · Reference` (`--reader-panel-width`). Each scrolls by itself; below `72rem` they stack, the filters fold behind `Filters (n)`, and the list becomes a grid of cards (`minmax(15rem, 1fr)`).
- The review in the reader: the black header with the sleeve (one cover, no mark, not a button), `PUBLISHED <date> · <channel>` in `--color-spine-muted`, the record at `--font-size-2xl`, and `Edit` (admin), `Open in Telegram`, `Copy link` as `spine` buttons; then the text at `--font-size-lg` with hashtag chips and the post links, `More like this`, and `← Previous / Next →`.
- A multi-release archive header shows square cover thumbnails in ledger order, with the part title beneath each. The grid wraps on narrow screens. The side panel shows the part identities and their shared tag and link lists.
- The top bar of the site has `uyepress`, `Reviews`, `About`, and `Admin` (dashed, only for the admin); the admin's has `Settings`, `View site` or `Open public page`, and `Sign out`.
- The workspace has three columns: reviews, editor, side panel. The side panel is exactly as wide as its Preview tab, `--post-column-width` plus `--player-column-width`, and the editor takes the rest. The side panel is as tall as its content, up to the height of the workspace. Each scrolls by itself; below `72rem` they stack.
- The Preview tab puts the post on the left and the album player on the right, with a `--border` line of full height between them. A long post scrolls alone, so the player stays in view. When the side panel is `36rem` or narrower, the player goes under the post and lists eight rows.
- Panels are separated by `--space-2` of ground and have `--space-2` padding.
- Controls in one row share a height: `--control-height`, `--control-height-sm` for chips, `--control-height-lg` in the header of the cover viewer.
- The cover viewer is a fullscreen grid on the ground. On the left is the square cover framed with `--border`, as tall as the viewport minus the padding, but leaving at least `18rem` for the right column. On the right are two panels, the pager with close and the record with the choice of the cover and the zoom, and under them the grid of covers: it lies on the ground without a panel and scrolls by itself when it is taller than the space left. Below `60rem` it is one column: pager, cover, record, grid.
- A tile in the grid of covers has the thumbnail over the source, resolution and format. The cover on display has the action fill; the cover in use has a `--color-highlight` check in the corner. The last tile is the dashed upload button.
- Toolbars align to the edges of their panel: tools on the left, modes on the right, free space between.
- Pages sit on the ground: their content is inside `Panel`s, and any text placed directly on the ground (the page title) must keep 4.5:1 against it in both themes.
- The editor column has no surface of its own: the header (black), publishing row, covers, post, and tech part are separate panels on the ground, `--space-2` apart.

## States

| State    | Look                                                             |
| -------- | ---------------------------------------------------------------- |
| Hover    | `--color-hover` background, or the `-hover` color of the fill    |
| Focus    | The global outline in `--color-focus`                            |
| Selected | `--color-primary` fill with `--color-primary-contrast` text      |
| Disabled | `--opacity-dim` and `cursor: not-allowed`                        |
| Addable  | `--border-dashed`                                                |

## Components

Components of `client/src/shared/ui` that carry the style. Use them instead of drawing the same thing again.

| Component                             | Use                                                               |
| ------------------------------------- | ----------------------------------------------------------------- |
| `Panel`                               | An outlined surface; an optional title is in small capitals       |
| `Button`                              | Actions: `primary`, `secondary`, `danger`, `ghost`, `spine` (outlined in spine text on the black header), `dashed`                |
| `ButtonLink`                          | A link that looks like a `Button` (same variants), for actions that open a page: `Edit`, `Open in Telegram`, `View site`; it keeps the link role |
| `IconButton`                          | An action shown as an icon with an accessible name; `lg` is the 44px target, outlined with the control fill, with a large thin icon, for the page ground |
| `Icon`                                | Every icon; text glyphs such as `×` are not icons. `thin` is the 1.5 stroke with square caps for large icons (`lg`, `xl`). The playback icons are solid |
| `SegmentedControl`                    | One choice out of two to four; `stretch` fills the width with equal segments |
| `Slider`                              | A position in a range, such as the time in a track: a ruled bar filled with the action color; its value is said in words |
| `ScrollRegion`                        | A named block that scrolls by itself and takes the keyboard focus |
| `Tabs`                                | Folder tabs (`primary`), or underlined ones inside a panel (`secondary`); with `fill` the panels reach the edges of the parent and scroll themselves |
| `TextField`, `SelectField`            | Labelled inputs over a shared `Field`; `compact` is the dashed, shorter input that adds an item to a row |
| `ToggleGrid`                          | Any number of choices, as two columns of toggle buttons with optional counts |
| `Switch`                              | An option that is on or off                                       |
| `Badge`, `Chip`, `ChipButton`         | Statuses (`highlight` tone: yellow, for the review status), removable values (editable by a click on the text, also the reader's active filters), clickable chips: `suggestion` (dashed, something to add) or `toggle` (outlined, a filter such as a decade or a hashtag; pressed is the action fill) |
| `CellGrid`, `Cell`                    | A ruled grid of cells that share single outlines: `quad` is four cells (two, then one when narrow), `fit` packs cells of 12rem or more |
| `SectionLabel`                        | Small uppercase caption of a row or group of fields               |
| `Dialog`, `ConfirmDialog`, `Toast`    | Layers above the page; `Dialog` with `size="fullscreen"` is the ground over the whole viewport with a visually hidden title (the cover viewer) |
| `ErrorState`, `Skeleton`, `Spinner`   | Failure (with an optional retry, named by `retryLabel`) and loading |

Entity components worth reusing: `ReviewListItem` (a card link under a tab; the tab names the status in the admin and the publication date in the reader; `PublishedReviewItem` draws a published review with it), `PostText` (Telegram text and entities; `tone="telegram"` in the post preview, `tone="site"` in the site's type at `--font-size-lg`), the dossier views `IdentityFacts`, `TagGroups` (tags by kind with weights; the admin passes a button for each name), `CreditsList`, `RelationsList`, `TextList` (with `Read ↗` to the first source), `ReviewLinksList`, `LinksList`, `FactList` with `FactRow` and `SourceList` (the ruled dossier rows: a small uppercase label about `6rem` wide, a strong value, source chips below; a disagreement between sources is a `--color-highlight` strip headed "Sources disagree"), `CoverThumbnail` (square cover with placeholder) and `CoverSleeve` (the review header's cover: outlined in spine text, a record in `--color-vinyl` peeking out, a yellow position mark, or a dashed "Add cover" square; without `onOpen` it is a picture, not a button, as in the reader).

The album player (`widgets/album-player`) has the transport buttons and the service in one row, then the seek bar, then the track list. Under `19.5rem` of its own width the row splits in two. The play button and the current track are filled with the action color; the track is also marked with `aria-current` and a play or pause icon instead of its number. On a compilation (artist `VA`) each track has its artist under the title, smaller and muted. A track without a stream is dimmed and disabled. A message replaces the seek bar when nothing can play, with "Switch to …" beside it when the review links to the other service. The "Refresh tracks" icon button sits beside the seek bar or message and drops under it below the same width; while it loads, it is busy (spinning icon, `aria-busy`) and keeps its focus, and a failure shows a toast and keeps the list. Services get no brand colors. In the reader, `PublishedAlbumPlayerProvider` plays a published review through the public routes: no `Refresh tracks`, and sign-in does not wait for drafts. Its `Listen` tab puts the cover at full width above the player; a click opens it fullscreen with the record and `Close` (or Escape).
