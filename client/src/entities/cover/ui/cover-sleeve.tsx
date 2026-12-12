import type { ReactNode } from 'react';

import { Icon, Spinner, VisuallyHidden } from '@/shared/ui';

import type { Cover } from '../model/cover';

import { CoverThumbnail } from './cover-thumbnail';
import { VinylDisc } from './vinyl-disc';

import styles from './cover-sleeve.module.css';

export interface CoverSleeveProps {
  readonly status?: 'pending' | 'error' | 'ready';
  /** The selected cover; without it the sleeve invites adding one, or stays empty when it cannot open. */
  readonly cover: Pick<Cover, 'image_url' | 'thumbnail_url'> | null;
  /** 1-based position of the selected cover among all covers; the mark is left out without it. */
  readonly position?: number | null;
  readonly count?: number;
  /** Opens the cover viewer; without it the sleeve is a picture, not a button. */
  readonly onOpen?: () => void;
  readonly onRetry?: () => void;
}

function Placeholder({
  status,
  onOpen,
  onRetry,
}: Pick<CoverSleeveProps, 'status' | 'onOpen' | 'onRetry'>): ReactNode {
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
  if (onOpen === undefined) {
    return (
      <div className={styles.placeholder} data-state="empty">
        No cover
      </div>
    );
  }
  return (
    <button type="button" className={styles.placeholder} data-state="empty" onClick={onOpen}>
      <Icon name="plus" thin size="lg" />
      Add cover
    </button>
  );
}

/** The selected cover as a sleeve with a record peeking out; one button that opens the cover viewer. */
export function CoverSleeve({
  status = 'ready',
  cover,
  position = null,
  count = 0,
  onOpen,
  onRetry,
}: CoverSleeveProps): ReactNode {
  if (status !== 'ready' || cover === null) {
    return <Placeholder status={status} onOpen={onOpen} onRetry={onRetry} />;
  }
  const picture = (
    <>
      <span className={styles.cover}>
        <CoverThumbnail src={cover.thumbnail_url ?? cover.image_url} alt="" size="fill" />
      </span>
      <VinylDisc />
    </>
  );
  if (onOpen === undefined) {
    return <div className={styles.sleeve}>{picture}</div>;
  }
  return (
    <button type="button" className={styles.sleeve} onClick={onOpen}>
      {picture}
      <PositionMark position={position} count={count} />
      <VisuallyHidden>Open covers</VisuallyHidden>
    </button>
  );
}

function PositionMark({
  position,
  count,
}: {
  readonly position: number | null;
  readonly count: number;
}): ReactNode {
  return position === null || count === 0 ? null : (
    <span className={styles.mark} aria-hidden="true">
      {`${String(position)} / ${String(count)}`}
    </span>
  );
}
