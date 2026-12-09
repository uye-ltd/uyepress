import type { ReactNode } from 'react';

import { Icon } from '@/shared/ui';

import styles from './page-button.module.css';

export interface PageButtonProps {
  readonly direction: 'previous' | 'next';
  readonly onClick: () => void;
}

/** Arrow that pages the covers; on wide screens it is the whole side column behind it. */
export function PageButton({ direction, onClick }: PageButtonProps): ReactNode {
  return (
    <button
      type="button"
      className={styles.button}
      data-direction={direction}
      aria-label={direction === 'previous' ? 'Previous cover' : 'Next cover'}
      onClick={onClick}
    >
      <Icon name={direction === 'previous' ? 'chevronLeft' : 'chevronRight'} size="xl" thin />
    </button>
  );
}
