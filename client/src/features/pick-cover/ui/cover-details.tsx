import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';
import { AlbumCaption } from '@/entities/review';
import type { AlbumCaptionProps } from '@/entities/review';

import { coverFormat, coverResolution, coverSource } from '../model/describe-cover';

import styles from './cover-details.module.css';

export interface CoverDetailsProps {
  readonly record: AlbumCaptionProps;
  /** Absent in the empty viewer: only the caption is shown. */
  readonly cover: Cover | null;
}

/** The record's caption and the source, resolution and format of the cover on display. */
export function CoverDetails({ record, cover }: CoverDetailsProps): ReactNode {
  const format = cover === null ? null : coverFormat(cover);
  return (
    <div className={styles.root}>
      <p className={styles.caption}>
        <AlbumCaption {...record} />
      </p>
      {cover !== null && (
        <dl className={styles.rows}>
          <Row term="Source" value={coverSource(cover)} />
          <Row term="Resolution" value={coverResolution(cover)} />
          {format !== null && <Row term="Format" value={format} />}
        </dl>
      )}
    </div>
  );
}

function Row({ term, value }: { readonly term: string; readonly value: string }): ReactNode {
  return (
    <div className={styles.row}>
      <dt className={styles.term}>{term}</dt>
      <dd className={styles.value}>{value}</dd>
    </div>
  );
}
