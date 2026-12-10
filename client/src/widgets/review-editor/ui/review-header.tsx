import type { ReactNode } from 'react';

import { AlbumCaption } from '@/entities/review';
import type { Review, TechPart } from '@/entities/review';

import { headerRecord } from '../model/header-record';

import styles from './review-header.module.css';

export interface ReviewHeaderProps {
  readonly review: Review;
  /** The live tech part, so the title follows the edits. */
  readonly tech: TechPart;
  /** Id of the title, for the labelled article. */
  readonly titleId: string;
  /** Space on the left for the cover. */
  readonly cover?: ReactNode;
  /** Status row above the title. */
  readonly children: ReactNode;
}

/** Black header block: the cover slot, the status row, and the record as the page title. */
export function ReviewHeader({
  review,
  tech,
  titleId,
  cover,
  children,
}: ReviewHeaderProps): ReactNode {
  const record = headerRecord(review, tech);
  return (
    <header className={styles.header}>
      {cover}
      <div className={styles.body}>
        <h1 id={titleId} className={styles.title}>
          <AlbumCaption {...record} />
        </h1>
        {children}
      </div>
    </header>
  );
}
