import { Link, useNavigate, useParams, useRouter, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { toggleTag, useLatestReviewSlug } from '@/entities/published-review';
import type { ReviewFilter } from '@/entities/published-review';
import { useIsAdmin } from '@/entities/session';
import { getErrorMessage } from '@/shared/api';
import { ButtonLink, ErrorState, Panel, Skeleton } from '@/shared/ui';
import { AlbumPlayer, PublishedAlbumPlayerProvider } from '@/widgets/album-player';
import { ReaderPanel } from '@/widgets/reader-panel';
import { ReaderSidebar } from '@/widgets/reader-sidebar';
import { ReviewReader } from '@/widgets/review-reader';

import { toFilter, toSearch } from '../model/search';
import type { ReaderSearch } from '../model/search';

import styles from './reader-page.module.css';

/** The public reader: the list with filters, the review, and its player and reference. */
export function ReaderPage(): ReactNode {
  const { slug } = useParams({ strict: false });
  const search: ReaderSearch = useSearch({ strict: false });
  const filter = toFilter(search);
  const navigate = useNavigate();
  const router = useRouter();
  const admin = useIsAdmin();
  const latest = useLatestReviewSlug();
  const current = slug ?? latest.slug;

  const setFilter = (next: ReviewFilter): void => {
    void navigate({ to: '.', search: toSearch(next), replace: true });
  };
  const getHref = (to: string): string =>
    router.buildLocation({ to: '/reviews/$slug', params: { slug: to }, search: toSearch(filter) })
      .href;
  const open = (to: string): void => {
    void navigate({ to: '/reviews/$slug', params: { slug: to }, search: toSearch(filter) });
  };

  return (
    <div className={styles.page}>
      <div className={styles.sidebar}>
        <ReaderSidebar
          filter={filter}
          onFilterChange={setFilter}
          activeSlug={current ?? undefined}
          getHref={getHref}
          onSelect={open}
        />
      </div>
      <div className={styles.review}>
        {current === undefined ? (
          latest.error === null ? (
            <Skeleton label="Loading the review" lines={10} />
          ) : (
            <ErrorState
              title="Could not load reviews"
              message={getErrorMessage(latest.error)}
              onRetry={latest.retry}
            />
          )
        ) : current === null ? (
          <Panel label="No reviews">
            <p className={styles.empty}>No reviews are published yet.</p>
          </Panel>
        ) : (
          <ReviewReader
            slug={current}
            filter={filter}
            onToggleTag={(tag) => {
              setFilter(toggleTag(filter, tag));
            }}
            getHref={getHref}
            onSelect={open}
            onResolved={(resolved) => {
              void navigate({
                to: '/reviews/$slug',
                params: { slug: resolved },
                search: toSearch(filter),
                replace: true,
              });
            }}
            {...(admin
              ? {
                  actions: (review) => (
                    <ButtonLink
                      variant="spine"
                      render={
                        <Link to="/admin/reviews/$reviewId" params={{ reviewId: review.id }} />
                      }
                    >
                      Edit
                    </ButtonLink>
                  ),
                }
              : {})}
          />
        )}
      </div>
      {typeof current === 'string' && (
        <div className={styles.side}>
          {/* Above the panel's tabs, so that music goes on while the reference is open. */}
          <PublishedAlbumPlayerProvider key={current} slug={current}>
            <ReaderPanel slug={current} player={<AlbumPlayer />} />
          </PublishedAlbumPlayerProvider>
        </div>
      )}
    </div>
  );
}
