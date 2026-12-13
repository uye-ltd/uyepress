import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { reviewQueries, useReviewRepository } from '@/entities/review';
import { ButtonLink } from '@/shared/ui';

/** `Open public page` on a published review of the admin, `View site` anywhere else. */
export function PublicPageLink(): ReactNode {
  const { reviewId } = useParams({ strict: false });
  const review = useQuery({
    ...reviewQueries.detail(useReviewRepository(), reviewId ?? ''),
    enabled: reviewId !== undefined,
  });
  const slug =
    review.data?.status === 'published' || review.data?.status === 'archive'
      ? review.data.slug
      : null;
  return typeof slug === 'string' && slug !== '' ? (
    <ButtonLink variant="secondary" render={<Link to="/reviews/$slug" params={{ slug }} />}>
      Open public page
    </ButtonLink>
  ) : (
    <ButtonLink variant="secondary" render={<Link to="/" />}>
      View site
    </ButtonLink>
  );
}
