import type { ReactNode } from 'react';

import type { PublishedReview } from '@/entities/published-review';
import { AlbumCaption } from '@/entities/review';
import { Button, Dialog, Panel } from '@/shared/ui';

import styles from './cover-viewer.module.css';

export interface CoverViewerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly review: PublishedReview;
  readonly src: string;
}

/** The cover over the whole window, with the record beside it; `Close` or Escape closes it. */
export function CoverViewer({ open, onOpenChange, review, src }: CoverViewerProps): ReactNode {
  const record = `${review.artist} — ${review.title}`;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Cover" size="fullscreen">
      <div className={styles.viewer}>
        <img className={styles.image} src={src} alt={`Cover of ${record}`} />
        <div className={styles.side}>
          <Panel label="Cover">
            <div className={styles.close}>
              <Button
                variant="secondary"
                onClick={() => {
                  onOpenChange(false);
                }}
              >
                Close
              </Button>
            </div>
          </Panel>
          <Panel label="Record">
            <p className={styles.record} data-selectable>
              <AlbumCaption
                artist={review.artist}
                album={review.title}
                year={review.year}
                label={review.label}
              />
            </p>
          </Panel>
        </div>
      </div>
    </Dialog>
  );
}
