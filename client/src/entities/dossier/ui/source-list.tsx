import type { ReactNode } from 'react';

import type { Provenance } from '../model/dossier';

import styles from './source-list.module.css';

/** Names of the sources of a fact, linked to the page where each was found. */
export function SourceList({ sources }: { readonly sources: readonly Provenance[] }): ReactNode {
  if (sources.length === 0) {
    return null;
  }
  return (
    <span className={styles.sources}>
      {sources.map((source, index) => (
        <span key={`${source.source}-${String(index)}`} className={styles.source}>
          {source.url === undefined || source.url === null ? (
            source.source
          ) : (
            <a href={source.url} target="_blank" rel="noreferrer" className={styles.link}>
              {source.source}
            </a>
          )}
        </span>
      ))}
    </span>
  );
}
