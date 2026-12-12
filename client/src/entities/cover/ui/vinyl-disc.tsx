import type { ReactNode } from 'react';

import styles from './vinyl-disc.module.css';

/** Decorative record with a yellow label. */
export function VinylDisc(): ReactNode {
  return (
    <svg className={styles.disc} viewBox="0 0 130 130" aria-hidden="true">
      <circle className={styles.body} cx="65" cy="65" r="63" />
      <circle className={styles.groove} cx="65" cy="65" r="52" />
      <circle className={styles.groove} cx="65" cy="65" r="42" />
      <circle className={styles.groove} cx="65" cy="65" r="32" />
      <circle className={styles.label} cx="65" cy="65" r="22" />
      <circle className={styles.hole} cx="65" cy="65" r="3" />
    </svg>
  );
}
