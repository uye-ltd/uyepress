import type { ReactNode } from 'react';

import { SourceList } from '@/entities/dossier';
import type { Discrepancy } from '@/entities/dossier';

import { humanize } from '../lib/format';

import styles from './discrepancies.module.css';

/** Fields on which sources give different values, one yellow strip per field. */
export function Discrepancies({ items }: { readonly items: readonly Discrepancy[] }): ReactNode {
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-label="Discrepancies" className={styles.section}>
      <h3 className={styles.title}>Discrepancies</h3>
      {items.map((discrepancy) => (
        <div key={discrepancy.field} className={styles.strip}>
          <span className={styles.flag}>Sources disagree</span>
          <div className={styles.field}>
            <span className={styles.label}>{humanize(discrepancy.field)}</span>
            <span className={styles.values}>
              {discrepancy.values.map((value, index) => (
                <span key={`${value.value}-${String(index)}`} className={styles.value}>
                  <b data-selectable>{value.value}</b>
                  <SourceList sources={value.sources} />
                </span>
              ))}
            </span>
          </div>
        </div>
      ))}
    </section>
  );
}
