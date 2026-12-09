import type { ReactNode } from 'react';

import styles from './album-caption.module.css';

export interface AlbumCaptionProps {
  readonly artist: string;
  readonly album: string;
  readonly year?: number | null | undefined;
  readonly label?: string | null | undefined;
}

/** A record in three lines of equal weight: `Artist`, `Album, Year`, `(Label)`. */
export function AlbumCaption({ artist, album, year, label }: AlbumCaptionProps): ReactNode {
  return (
    <span className={styles.caption}>
      <span className={styles.line}>{artist}</span>{' '}
      <span className={styles.line}>
        {year === null || year === undefined ? album : `${album}, ${String(year)}`}
      </span>
      {label !== null && label !== undefined && label !== '' && (
        <>
          {' '}
          <span className={styles.line}>{`(${label})`}</span>
        </>
      )}
    </span>
  );
}
