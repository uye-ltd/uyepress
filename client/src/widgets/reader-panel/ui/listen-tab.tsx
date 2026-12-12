import { useState } from 'react';
import type { ReactNode } from 'react';

import { CoverThumbnail } from '@/entities/cover';
import type { PublishedReview } from '@/entities/published-review';

import { CoverViewer } from './cover-viewer';

import styles from './reader-panel.module.css';

/** The cover at full width, which opens fullscreen, over the album player. */
export function ListenTab({
  review,
  player,
}: {
  readonly review: PublishedReview;
  readonly player: ReactNode;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const { cover } = review;
  return (
    <div className={styles.listen}>
      {cover === null ? (
        <div className={styles.cover}>
          <CoverThumbnail src={null} alt="No cover" size="fill" />
        </div>
      ) : (
        <>
          <button
            type="button"
            className={styles.coverButton}
            aria-label="Open cover"
            onClick={() => {
              setOpen(true);
            }}
          >
            <CoverThumbnail src={cover.image_url} alt="" size="fill" />
          </button>
          <CoverViewer open={open} onOpenChange={setOpen} review={review} src={cover.image_url} />
        </>
      )}
      {player}
    </div>
  );
}
