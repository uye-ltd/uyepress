import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { publishedReviewQueries, usePublishedReviewRepository } from '@/entities/published-review';
import { ScrollRegion, Skeleton, Tabs } from '@/shared/ui';

import { ListenTab } from './listen-tab';
import { PartReferences } from './part-references';
import { ReferenceTabs } from './reference-tabs';

import styles from './reader-panel.module.css';

export interface ReaderPanelProps {
  readonly slug: string;
  /** The album player, shown under the cover when the review has an album to play. */
  readonly player: ReactNode;
}

/** The side panel of a published review: its cover and player, and its reference data. */
export function ReaderPanel({ slug, player }: ReaderPanelProps): ReactNode {
  const review = useQuery(publishedReviewQueries.detail(usePublishedReviewRepository(), slug));
  if (review.data === undefined) {
    return review.isPending ? (
      <aside className={styles.root} aria-label="Listen and reference">
        <div className={styles.padded}>
          <Skeleton label="Loading the album" lines={8} />
        </div>
      </aside>
    ) : null;
  }
  const data = review.data;
  if ((data.parts?.length ?? 0) > 1) {
    return (
      <aside className={styles.root} aria-label="Reference">
        <ScrollRegion label="Reference">
          <div className={styles.padded}>
            <PartReferences review={data} />
          </div>
        </ScrollRegion>
      </aside>
    );
  }
  return (
    <aside className={styles.root} aria-label="Listen and reference">
      <Tabs
        label="Side panel"
        fill
        items={[
          {
            value: 'listen',
            label: 'Listen',
            content: (
              <ScrollRegion label="Listen">
                <div className={styles.padded}>
                  <ListenTab review={data} player={data.albums.length > 0 ? player : null} />
                </div>
              </ScrollRegion>
            ),
          },
          {
            value: 'reference',
            label: 'Reference',
            content: (
              <ScrollRegion label="Reference">
                <div className={styles.padded}>
                  <ReferenceTabs review={data} />
                </div>
              </ScrollRegion>
            ),
          },
        ]}
      />
    </aside>
  );
}
