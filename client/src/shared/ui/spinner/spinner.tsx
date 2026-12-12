import type { ReactNode } from 'react';

import { VisuallyHidden } from '../visually-hidden';

import styles from './spinner.module.css';

/** Loading indicator announced to assistive technology. */
export function Spinner({
  label = 'Loading',
  size = 'md',
}: {
  readonly label?: string;
  readonly size?: 'md' | 'sm';
}): ReactNode {
  return (
    <span role="status" className={styles.spinner} data-size={size}>
      <VisuallyHidden>{label}</VisuallyHidden>
    </span>
  );
}
