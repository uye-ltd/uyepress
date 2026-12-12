import type { ReactNode } from 'react';

import type { Provenance } from '../model/dossier';

import styles from './source-list.module.css';

/** Names of the sources of a fact as small chips, linked to the page where each was found. */
export function SourceList({ sources }: { readonly sources: readonly Provenance[] }): ReactNode {
  if (sources.length === 0) {
    return null;
  }
  return (
    <span className={styles.sources}>
      {sources.map((source, index) =>
        source.url === undefined || source.url === null ? (
          <span key={`${source.source}-${String(index)}`} className={styles.source}>
            {source.source}
          </span>
        ) : (
          <a
            key={`${source.source}-${String(index)}`}
            href={source.url}
            target="_blank"
            rel="noreferrer"
            className={styles.source}
          >
            {source.source}
          </a>
        ),
      )}
    </span>
  );
}
