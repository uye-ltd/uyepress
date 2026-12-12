import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  PublishedReviewItem,
  publishedReviewQueries,
  usePublishedReviewRepository,
} from '@/entities/published-review';
import { Panel, SectionLabel } from '@/shared/ui';

import { RELATED_TITLES } from '../lib/related-titles';

import styles from './review-reader.module.css';

export interface MoreLikeThisProps {
  readonly slug: string;
  readonly getHref: (slug: string) => string;
  readonly onSelect: (slug: string) => void;
}

/** Other reviews of the same artist, the same label, or with shared tags; hidden when there are none. */
export function MoreLikeThis({ slug, getHref, onSelect }: MoreLikeThisProps): ReactNode {
  const related = useQuery(publishedReviewQueries.related(usePublishedReviewRepository(), slug));
  const groups = related.data ?? [];
  if (groups.length === 0) {
    return null;
  }
  return (
    <Panel title="More like this">
      <div className={styles.groups}>
        {groups.map((group) => (
          <section
            key={group.kind}
            className={styles.group}
            aria-label={RELATED_TITLES[group.kind]}
          >
            <SectionLabel>{RELATED_TITLES[group.kind]}</SectionLabel>
            <ul className={styles.cards}>
              {group.reviews.map((review) => (
                <li key={review.id}>
                  <PublishedReviewItem
                    review={review}
                    active={false}
                    href={getHref(review.slug)}
                    onSelect={() => {
                      onSelect(review.slug);
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Panel>
  );
}
