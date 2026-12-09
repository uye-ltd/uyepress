import type { ReactNode } from 'react';

import { Icon, Spinner, VisuallyHidden } from '@/shared/ui';

import type { Cover } from '../model/cover';

import { CoverThumbnail } from './cover-thumbnail';
import { VinylDisc } from './vinyl-disc';

import styles from './cover-sleeve.module.css';

export interface CoverSleeveProps {
  readonly status: 'pending' | 'error' | 'ready';
  /** The selected cover; without it the sleeve invites adding one. */
  readonly cover: Cover | null;
  /** 1-based position of the selected cover among all covers. */
  readonly position: number | null;
  readonly count: number;
  readonly onOpen: () => void;
  readonly onRetry: () => void;
}

/** The selected cover as a sleeve with a record peeking out; one button that opens the cover viewer. */
export function CoverSleeve({
  status,
  cover,
  position,
  count,
  onOpen,
  onRetry,
}: CoverSleeveProps): ReactNode {
  if (status === 'pending') {
    return (
      <div className={styles.placeholder} data-state="pending">
        <Spinner label="Loading covers" />
      </div>
    );
  }
  if (status === 'error') {
    return (
      <button type="button" className={styles.placeholder} data-state="error" onClick={onRetry}>
        Could not load covers. Retry
      </button>
    );
  }
  if (cover === null) {
    return (
      <button type="button" className={styles.placeholder} data-state="empty" onClick={onOpen}>
        <Icon name="plus" thin size="lg" />
        Add cover
      </button>
    );
  }
  return (
    <button type="button" className={styles.sleeve} onClick={onOpen}>
      <span className={styles.cover}>
        <CoverThumbnail src={cover.thumbnail_url ?? cover.image_url} alt="" size="fill" />
      </span>
      <VinylDisc />
      {position !== null && count > 0 && (
        <span className={styles.mark} aria-hidden="true">
          {`${String(position)} / ${String(count)}`}
        </span>
      )}
      <VisuallyHidden>Open covers</VisuallyHidden>
    </button>
  );
}
