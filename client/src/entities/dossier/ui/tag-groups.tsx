import type { ReactNode } from 'react';

import { groupBy, humanize } from '../lib/format';
import type { Tag } from '../model/dossier';

import { EmptyNote } from './empty-note';
import { FactList } from './fact-list';
import { FactRow } from './fact-row';
import { SourceList } from './source-list';

import styles from './tag-groups.module.css';

export interface TagGroupsProps {
  readonly tags: readonly Tag[];
  /** Draws the name of a tag, for example as a button that adds it; plain text by default. */
  readonly sourceCount?: (tag: Tag) => number;
  readonly renderName?: (tag: Tag) => ReactNode;
}

/** Tags of the dossier grouped by kind, heaviest first, with weights and sources. */
export function TagGroups({
  tags,
  sourceCount,
  renderName = (tag) => tag.name,
}: TagGroupsProps): ReactNode {
  if (tags.length === 0) {
    return <EmptyNote>No tags.</EmptyNote>;
  }
  const sorted = [...tags].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  return (
    <div className={styles.stack}>
      {groupBy(sorted, (tag) => tag.kind ?? 'tag').map(([kind, group]) => (
        <section key={kind} aria-label={humanize(kind)} className={styles.section}>
          <h3 className={styles.title}>{humanize(kind)}</h3>
          <FactList>
            {group.map((tag, index) => (
              <FactRow
                key={`${tag.name}-${String(index)}`}
                label={
                  tag.weight === null || tag.weight === undefined
                    ? ''
                    : `${String(Math.round(tag.weight * 100))}%`
                }
                detail={
                  <>
                    {sourceCount !== undefined && `${String(sourceCount(tag))} sources `}
                    <SourceList sources={tag.sources} />
                  </>
                }
              >
                {renderName(tag)}
              </FactRow>
            ))}
          </FactList>
        </section>
      ))}
    </div>
  );
}
