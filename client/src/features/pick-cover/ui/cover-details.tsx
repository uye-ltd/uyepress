import type { ReactNode } from 'react';

import { AlbumCaption } from '@/entities/review';
import type { AlbumCaptionProps } from '@/entities/review';

import styles from './cover-details.module.css';

export interface CoverDetailsProps {
  readonly record: AlbumCaptionProps;
  /** Controls of the cover on display, under the caption. */
  readonly children?: ReactNode;
}

/** The record's caption with the controls of the cover on display. */
export function CoverDetails({ record, children }: CoverDetailsProps): ReactNode {
  return (
    <div className={styles.root}>
      <p className={styles.caption}>
        <AlbumCaption {...record} />
      </p>
      {children !== undefined && <div className={styles.controls}>{children}</div>}
    </div>
  );
}
