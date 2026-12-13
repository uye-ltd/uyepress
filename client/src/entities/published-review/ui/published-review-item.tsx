import type { ReactNode } from 'react';

import { CoverThumbnail } from '@/entities/cover/@x/published-review';
import { ReviewListItem } from '@/entities/review/@x/published-review';

import { formatPublishedDate } from '../lib/format-date';
import type { PublishedReviewCard } from '../model/published-review';

export interface PublishedReviewItemProps {
  readonly review: PublishedReviewCard;
  readonly active: boolean;
  readonly href: string;
  readonly onSelect: () => void;
}

/** A published review as a card link under its publication date. */
export function PublishedReviewItem({
  review,
  active,
  href,
  onSelect,
}: PublishedReviewItemProps): ReactNode {
  const date = formatPublishedDate(review.published_at);
  const tab = review.status === 'archive' ? `Archive · ${date}` : date;
  return (
    <ReviewListItem
      record={{
        artist: review.artist,
        album: review.title,
        year: review.year,
        label: review.label,
      }}
      tab={tab}
      href={href}
      active={active}
      onSelect={onSelect}
      thumbnail={
        <CoverThumbnail
          src={review.cover?.thumbnail_url ?? review.cover?.image_url ?? null}
          alt=""
        />
      }
    />
  );
}
