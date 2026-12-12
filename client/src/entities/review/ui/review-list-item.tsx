import type { MouseEvent, ReactNode } from 'react';

import type { LookupStatus } from '../model/review';

import { AlbumCaption } from './album-caption';
import type { AlbumCaptionProps } from './album-caption';
import { CardTab } from './card-tab';
import { LookupIndicator } from './lookup-indicator';

import styles from './review-list-item.module.css';

export interface ReviewListItemProps {
  /** The record, written in three lines. */
  readonly record: AlbumCaptionProps;
  /** Text of the tab on the top edge: the status, or the publication date. */
  readonly tab: string;
  readonly href: string;
  readonly active: boolean;
  /** Cover thumbnail, rendered by the caller. */
  readonly thumbnail: ReactNode;
  /** Opens the review without leaving the page; modified clicks keep the link's behavior. */
  readonly onSelect: () => void;
  /** Progress of the review's lookup, shown on the card while it runs or after it fails. */
  readonly lookupStatus?: LookupStatus;
}

/** Card link to a review in a list: a tab, the cover, the record caption, and lookup progress. */
export function ReviewListItem({
  record,
  tab,
  href,
  active,
  thumbnail,
  onSelect,
  lookupStatus,
}: ReviewListItemProps): ReactNode {
  const select = (event: MouseEvent<HTMLAnchorElement>): void => {
    // Modified clicks keep the browser's behavior, such as opening a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    onSelect();
  };
  return (
    <a
      href={href}
      className={styles.item}
      aria-current={active ? 'page' : undefined}
      onClick={select}
    >
      <CardTab label={tab} selected={active} />
      <span className={styles.card}>
        <span className={styles.thumb}>{thumbnail}</span>
        <span className={styles.caption}>
          <AlbumCaption {...record} />
        </span>
        {lookupStatus !== undefined && <LookupIndicator status={lookupStatus} />}
      </span>
    </a>
  );
}
