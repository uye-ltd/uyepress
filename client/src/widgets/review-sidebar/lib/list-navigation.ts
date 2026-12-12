import type { KeyboardEvent } from 'react';

/** Moves focus between the links of a list with the arrow, Home, and End keys. */
export function moveFocusInList(event: KeyboardEvent<HTMLElement>): void {
  const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
  if (!keys.includes(event.key)) {
    return;
  }
  const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('a[href]')];
  if (links.length === 0) {
    return;
  }
  event.preventDefault();
  const current = links.indexOf(document.activeElement as HTMLAnchorElement);
  const last = links.length - 1;
  const next = {
    ArrowDown: current < 0 ? 0 : Math.min(current + 1, last),
    ArrowUp: current < 0 ? last : Math.max(current - 1, 0),
    Home: 0,
    End: last,
  }[event.key as 'ArrowDown' | 'ArrowUp' | 'Home' | 'End'];
  links[next]?.focus();
}
