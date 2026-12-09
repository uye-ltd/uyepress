import type { ReactNode } from 'react';

import styles from './icon.module.css';

const PATHS = {
  close: 'M6 6l12 12M18 6L6 18',
  spoiler:
    'M3 3l18 18M10.6 6.1A9 9 0 0121 12a13 13 0 01-2.5 3.2M6.3 6.4A13 13 0 003 12s3.5 6 9 6a8 8 0 003.2-.7',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  quote: 'M4 6v12M9 8h11M9 12h11M9 16h7',
} as const;

export type IconName = keyof typeof PATHS;

export interface IconProps {
  readonly name: IconName;
  readonly size?: 'sm' | 'md' | 'lg';
}

/** Decorative stroke icon that follows the text color; name the control that holds it. */
export function Icon({ name, size = 'md' }: IconProps): ReactNode {
  return (
    <svg
      className={styles.icon}
      data-size={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
