import type { ReactNode } from 'react';

import { CoverThumbnail } from '@/entities/cover';
import { formatPublishedDate } from '@/entities/published-review';
import type { PublishedReview } from '@/entities/published-review';
import { AlbumCaption } from '@/entities/review';
import { Badge, Button, ButtonLink, Icon } from '@/shared/ui';

import { useCopyLink } from '../model/use-copy-link';

import styles from './review-reader.module.css';

export interface ReaderHeaderProps {
  readonly review: PublishedReview;
  /** Id of the title, for the labelled article. */
  readonly titleId: string;
  /** More actions, such as `Edit` for the admin. */
  readonly actions?: ReactNode;
}

/** Review header with actions, publication details, the record title, and covers for bundles. */
export function ReaderHeader({ review, titleId, actions }: ReaderHeaderProps): ReactNode {
  const copyLink = useCopyLink();
  const parts = review.parts ?? [];
  const published = [formatPublishedDate(review.published_at, 'long'), review.channel_title]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
  return (
    <header className={styles.header}>
      {parts.length > 1 && (
        <ul className={styles.partCovers} aria-label="Release covers">
          {parts.map((part) => (
            <li key={part.part_index} className={styles.partCover}>
              <div className={styles.partSleeve}>
                <CoverThumbnail
                  src={part.cover?.thumbnail_url ?? part.cover?.image_url ?? null}
                  alt={
                    part.cover === null ? `No cover for ${part.title}` : `Cover of ${part.title}`
                  }
                  size="fill"
                />
              </div>
              <span data-selectable>{part.title}</span>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.headerMeta}>
        <p className={styles.published}>
          <Badge tone="highlight">{review.status === 'archive' ? 'Archive' : 'Published'}</Badge>
          <span data-selectable>{published}</span>
        </p>
        <div className={styles.actions}>
          {actions}
          {review.vk_url !== null && (
            <ButtonLink
              variant="spine"
              render={
                <a
                  href={review.vk_url}
                  target="_blank"
                  rel="noreferrer"
                  title="Open the source post in VK"
                />
              }
            >
              Open in VK ↗
            </ButtonLink>
          )}
          {review.telegram_url !== null && (
            <ButtonLink
              variant="spine"
              render={
                <a
                  href={review.telegram_url}
                  target="_blank"
                  rel="noreferrer"
                  title="Open the post in Telegram"
                />
              }
            >
              Open in Telegram ↗
            </ButtonLink>
          )}
          <Button
            variant="spine"
            onClick={() => {
              copyLink(review.path);
            }}
          >
            <Icon name="link" />
            Copy link
          </Button>
        </div>
      </div>
      <h1 id={titleId} className={styles.record} data-selectable>
        <AlbumCaption
          artist={review.artist}
          album={review.title}
          year={review.year}
          label={review.label}
        />
      </h1>
    </header>
  );
}
