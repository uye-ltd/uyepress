import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { DossierNotFoundError, dossierQueries, useDossierRepository } from '@/entities/dossier';
import type { Dossier } from '@/entities/dossier';
import { isLookupActive, reviewQueries, useReviewRepository } from '@/entities/review';
import type { Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { addHashtag } from '@/features/edit-tech-part';
import { RefreshLookupButton } from '@/features/refresh-lookup';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Skeleton, Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';

import {
  CreditsList,
  ErrorsList,
  LinksList,
  MetricsList,
  RelationsList,
  ReviewLinksList,
} from './fact-lists';
import { OverviewTab } from './overview-tab';
import { TagsTab } from './tags-tab';
import { TextsTab } from './texts-tab';

import styles from './reference-panel.module.css';

/** Reference panel of a review: its deadwax dossier in tabs, or the lookup progress. */
export function ReferencePanel({ reviewId }: { readonly reviewId: string }): ReactNode {
  const repository = useReviewRepository();
  const review = useQuery(reviewQueries.detail(repository, reviewId));
  if (review.isPending) {
    return <Skeleton label="Loading reference" lines={6} />;
  }
  if (review.isError) {
    return null;
  }
  return <ReviewReference review={review.data} />;
}

function ReviewReference({ review }: { readonly review: Review }): ReactNode {
  const repository = useDossierRepository();
  const done = review.lookup_status === 'done';
  const dossier = useQuery({ ...dossierQueries.detail(repository, review.id), enabled: done });

  if (isLookupActive(review.lookup_status)) {
    return (
      <div className={styles.state}>
        <p className={styles.muted}>
          Looking up {review.artist_query} — {review.album_query}…
        </p>
        <Skeleton label="Looking up the dossier" lines={8} />
      </div>
    );
  }
  if (review.lookup_status === 'failed') {
    return (
      <div className={styles.state}>
        <ErrorState title="Lookup failed" message={review.lookup_error ?? undefined} />
        <RefreshLookupButton review={review} />
      </div>
    );
  }
  if (dossier.isPending) {
    return <Skeleton label="Loading the dossier" lines={8} />;
  }
  if (dossier.isError) {
    return dossier.error instanceof DossierNotFoundError ? (
      <div className={styles.state}>
        <p className={styles.empty}>No dossier yet.</p>
        <RefreshLookupButton review={review} />
      </div>
    ) : (
      <ErrorState
        title="Could not load the dossier"
        message={getErrorMessage(dossier.error)}
        onRetry={() => void dossier.refetch()}
      />
    );
  }
  return <DossierTabs review={review} dossier={dossier.data} />;
}

type ListKey =
  'tags' | 'texts' | 'credits' | 'metrics' | 'relations' | 'review_links' | 'links' | 'errors';

function list<K extends ListKey>(dossier: Dossier, key: K): NonNullable<Dossier[K]> {
  return dossier[key] ?? ([] as NonNullable<Dossier[K]>);
}

function count(label: string, items: readonly unknown[]): string {
  return items.length === 0 ? label : `${label} ${String(items.length)}`;
}

function DossierTabs({
  review,
  dossier,
}: {
  readonly review: Review;
  readonly dossier: Dossier;
}): ReactNode {
  const draft = useReviewDraft(review);
  const tags = list(dossier, 'tags');
  const texts = list(dossier, 'texts');
  const credits = list(dossier, 'credits');
  const metrics = list(dossier, 'metrics');
  const relations = list(dossier, 'relations');
  const reviewLinks = list(dossier, 'review_links');
  const links = list(dossier, 'links');
  const errors = list(dossier, 'errors');
  const items: TabItem[] = [
    { value: 'overview', label: 'Overview', content: <OverviewTab dossier={dossier} /> },
    {
      value: 'tags',
      label: count('Tags', tags),
      content: (
        <TagsTab
          tags={tags}
          selected={draft.tech.tags ?? []}
          onAdd={(hashtag) => {
            draft.updateTech((tech) => ({ ...tech, tags: addHashtag(tech.tags ?? [], hashtag) }));
          }}
        />
      ),
    },
    { value: 'texts', label: count('Texts', texts), content: <TextsTab texts={texts} /> },
    {
      value: 'credits',
      label: count('Credits', credits),
      content: <CreditsList credits={credits} />,
    },
    {
      value: 'metrics',
      label: count('Metrics', metrics),
      content: <MetricsList metrics={metrics} />,
    },
    {
      value: 'relations',
      label: count('Relations', relations),
      content: <RelationsList relations={relations} />,
    },
    {
      value: 'review-links',
      label: count('Review links', reviewLinks),
      content: <ReviewLinksList links={reviewLinks} />,
    },
    { value: 'links', label: count('Links', links), content: <LinksList links={links} /> },
    { value: 'errors', label: count('Errors', errors), content: <ErrorsList errors={errors} /> },
  ];
  return (
    <div className={styles.root}>
      <Tabs label="Dossier" variant="secondary" items={items} />
      <p className={styles.generated}>
        Looked up {new Date(dossier.generated_at).toLocaleString('en-GB')}
      </p>
    </div>
  );
}
