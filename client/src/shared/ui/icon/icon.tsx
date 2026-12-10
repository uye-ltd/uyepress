import type { ReactNode } from 'react';

import styles from './icon.module.css';

const PATHS = {
  close: 'M6 6l12 12M18 6L6 18',
  spoiler:
    'M3 3l18 18M10.6 6.1A9 9 0 0121 12a13 13 0 01-2.5 3.2M6.3 6.4A13 13 0 003 12s3.5 6 9 6a8 8 0 003.2-.7',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  quote: 'M4 6v12M9 8h11M9 12h11M9 16h7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l5 5 9-10',
  chevronDown: 'M6 9l6 6 6-6',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronRight: 'M9 6l6 6-6 6',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  previous: 'M20 4L9 12l11 8zM4 4h3v16H4z',
  next: 'M4 4l11 8-11 8zM17 4h3v16h-3z',
  refresh: 'M20 12a8 8 0 11-2.3-5.7M20 4v5h-5',
} as const;

/** Large glyphs for the thin stroke: they fill the same 16 unit box, so icons align by their edges. */
const THIN_PATHS: Partial<Record<keyof typeof PATHS, string>> = {
  close: 'M4 4l16 16M20 4L4 20',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  chevronLeft: 'M15 4l-8 8 8 8',
  chevronRight: 'M9 4l8 8-8 8',
};

/** Solid glyphs, drawn without a stroke. */
const FILLED: ReadonlySet<string> = new Set(['play', 'pause', 'previous', 'next']);

export type IconName = keyof typeof PATHS;

export interface IconProps {
  readonly name: IconName;
  readonly size?: 'sm' | 'md' | 'lg' | 'xl';
  /** A 1.5 stroke with square caps for large icons. */
  readonly thin?: boolean;
}

const stroke = (thin: boolean) =>
  ({
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: thin ? 1.5 : 2,
    strokeLinecap: thin ? 'square' : 'round',
    strokeLinejoin: thin ? 'miter' : 'round',
  }) as const;

/** Decorative icon that follows the text color; name the control that holds it. */
export function Icon({ name, size = 'md', thin = false }: IconProps): ReactNode {
  return (
    <svg
      className={styles.icon}
      data-size={size}
      viewBox="0 0 24 24"
      {...(FILLED.has(name) ? { fill: 'currentColor' } : stroke(thin))}
      aria-hidden="true"
    >
      <path d={(thin ? THIN_PATHS[name] : undefined) ?? PATHS[name]} />
    </svg>
  );
}
