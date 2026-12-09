import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { ExternalId } from '@/entities/dossier';

import { humanize } from '../lib/format';

import styles from './reference-panel.module.css';

/** Identifiers of the record on other services. */
export function ExternalIds({ items }: { readonly items: readonly ExternalId[] }): ReactNode {
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-label="External IDs" className={styles.section}>
      <h3 className={styles.sectionTitle}>External IDs</h3>
      <FactList>
        {items.map((id) => (
          <FactRow
            key={`${id.kind}-${id.value}`}
            label={humanize(id.kind)}
            detail={<SourceList sources={id.sources} />}
          >
            <code className={styles.code}>{id.value}</code>
          </FactRow>
        ))}
      </FactList>
    </section>
  );
}
