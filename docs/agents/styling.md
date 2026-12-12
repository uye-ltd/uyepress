# Styling

How to write styles and visual components in `client/`. What they should look like is in the [Design system](design-system.md).

## Tokens

- Take colors, outlines, spacing, radii, type, layers and opacity from tokens. Stylelint rejects raw values.
- Name a token by its role, not its value: `--color-highlight`, not `--color-yellow`. Add one when a role is new; do not add a second token for an existing role.
- Give every new color a light and a dark value, or put it with the theme-independent ones. Text needs a contrast of 4.5:1 in both themes.
- Draw outlines with `var(--border)` or one of its variants, never `1px solid …`.
- Use `--tg-*` only in the post preview, and nothing else there.

## CSS Modules

- One module per component, next to it, with camelCase class names.
- A class styles its own element. Do not reach into a child component; give that component a prop.
- Show variants and states through attributes (`data-variant`, `data-size`, `data-state`, `aria-*`), not through joined class names.
- The parent sets the space between children with `gap`. A component has no outer margin.
- Lay out with grid or flex. Use absolute positioning only for an overlay on the same element.
- Put the rules of a narrow screen in a media query at the end of the module.

## Components

- Look in `shared/ui` first. Extend a component with a prop before copying it.
- Move a pattern to `shared/ui` when a second place needs it and it carries no business meaning. One that names a review, cover or channel belongs to its entity.
- A component does one thing: it loads data, holds state, or draws. Split it when it needs a comment to separate its parts, has more than one `useState` for unrelated things, or grows past about 100 lines.
- Move state and effects into a hook in `model/`, static tables into their own module, and repeated markup into a child component.
- Prefer slots (`children`, `toolbarEnd`, `labelAction`) to flags that switch layouts. Slots also let a widget combine features that must not import each other.
- Do not accept `className` or `style` props in `shared/ui`.
- Export only what is used; `knip` fails on the rest.

## Text selection

- Text is not selectable by default (`global.css`). Mark content a person may copy (values, post text, errors, statuses) with a bare `data-selectable` on the narrowest element. Buttons and headings inside it stay unselectable unless they carry the attribute themselves.
- Shared components that always show content (`ErrorState`, toasts, field errors) carry it themselves.
- Put `draggable={false}` on a link inside selectable text, or dragging over it drags the link instead of selecting.

## Accessibility

- Use real controls. Every icon-only control has an accessible name.
- Color never carries meaning alone.
- Keep the focus outline. Check the tab order after moving things.
- Use `role`, `aria-pressed`, `aria-current` or a Base UI state as the styling hook, so looks and semantics cannot diverge.

## Checklist

1. `pnpm check`, then `pnpm test:e2e`, which runs axe in both themes.
2. Look at the change in Vite at 1440px and at a narrow width, in the light and dark theme.
3. A new role or component is described in the [Design system](design-system.md).
