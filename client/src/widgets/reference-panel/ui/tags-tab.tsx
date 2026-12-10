import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { Tag } from '@/entities/dossier';
import { normalizeHashtag } from '@/features/edit-tech-part';
import { ChipButton } from '@/shared/ui';

import { groupBy, humanize } from '../lib/format';

import { Empty } from './empty';

import styles from './reference-panel.module.css';

export interface TagsTabProps {
  readonly tags: readonly Tag[];
  /** Hashtags already in the tech part. */
  readonly selected: readonly string[];
  readonly onAdd: (hashtag: string) => void;
}

/** All tags of the dossier grouped by kind; clicking one adds its hashtag to the tech part. */
export function TagsTab({ tags, selected, onAdd }: TagsTabProps): ReactNode {
  if (tags.length === 0) {
    return <Empty>No tags.</Empty>;
  }
  const sorted = [...tags].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  return (
    <div className={styles.stack}>
      {groupBy(sorted, (tag) => tag.kind ?? 'tag').map(([kind, group]) => (
        <section key={kind} aria-label={humanize(kind)} className={styles.section}>
          <h3 className={styles.sectionTitle}>{humanize(kind)}</h3>
          <FactList>
            {group.map((tag, index) => {
              const hashtag = normalizeHashtag(tag.name);
              const added = selected.includes(hashtag);
              return (
                <FactRow
                  key={`${tag.name}-${String(index)}`}
                  label={
                    tag.weight === null || tag.weight === undefined
                      ? ''
                      : `${String(Math.round(tag.weight * 100))}%`
                  }
                  detail={<SourceList sources={tag.sources} />}
                >
                  <ChipButton
                    selectable
                    label={added ? `#${hashtag} added` : `Add #${hashtag}`}
                    pressed={added}
                    disabled={added || hashtag === ''}
                    onClick={() => {
                      onAdd(hashtag);
                    }}
                  >
                    {tag.name}
                  </ChipButton>
                </FactRow>
              );
            })}
          </FactList>
        </section>
      ))}
    </div>
  );
}
