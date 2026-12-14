import type { ReactNode } from 'react';

import { CoverThumbnail } from '@/entities/cover';
import type { Review } from '@/entities/review';
import { Badge, Panel } from '@/shared/ui';

import styles from './archive-texts.module.css';

/** Catalog identities, outcomes, and covers imported with an archive bundle. */
export function ArchiveParts({ review }: { readonly review: Review }): ReactNode {
  const parts = review.archive?.parts ?? [];
  if (parts.length < 2) {
    return null;
  }

  return (
    <Panel label="Release parts">
      <div className={styles.posts}>
        {parts.map((part) => (
          <div className={styles.meta} key={part.part_index}>
            <CoverThumbnail
              src={part.cover?.thumbnail_url ?? part.cover?.image_url ?? null}
              alt=""
            />
            <span data-selectable>
              {`${part.artist} — ${part.title}`}
              {[part.year, part.label]
                .filter((value) => value !== null)
                .map((value) => ` · ${String(value)}`)}
            </span>
            <Badge tone={part.status === 'matched' ? 'success' : 'neutral'}>
              {part.status === 'matched' ? 'Matched' : 'No match'}
            </Badge>
          </div>
        ))}
      </div>
    </Panel>
  );
}
