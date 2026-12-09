import type { ReactNode } from 'react';

import { Icon } from '@/shared/ui';

import styles from './zoom-control.module.css';

export interface ZoomControlProps {
  readonly label: string;
  readonly canZoomIn: boolean;
  readonly canZoomOut: boolean;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
}

/** Joined strip "− | 1.2x | +" that steps the zoom. */
export function ZoomControl({
  label,
  canZoomIn,
  canZoomOut,
  onZoomIn,
  onZoomOut,
}: ZoomControlProps): ReactNode {
  return (
    <div role="group" aria-label="Zoom" className={styles.strip}>
      <button
        type="button"
        className={styles.step}
        aria-label="Zoom out"
        disabled={!canZoomOut}
        onClick={onZoomOut}
      >
        <Icon name="minus" />
      </button>
      <output className={styles.value}>{label}</output>
      <button
        type="button"
        className={styles.step}
        aria-label="Zoom in"
        disabled={!canZoomIn}
        onClick={onZoomIn}
      >
        <Icon name="plus" />
      </button>
    </div>
  );
}
