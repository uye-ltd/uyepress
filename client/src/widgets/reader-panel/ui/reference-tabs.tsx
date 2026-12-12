import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  CreditsList,
  DossierNotFoundError,
  dossierQueries,
  LinksList,
  RelationsList,
  ReviewLinksList,
  TagGroups,
  TextList,
  useDossierRepository,
} from '@/entities/dossier';
import type { PublicDossier } from '@/entities/dossier';
import type { PublishedReview } from '@/entities/published-review';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Skeleton, Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';

import { referenceCounts } from '../lib/reference-counts';

import { OverviewTab } from './overview-tab';

import styles from './reader-panel.module.css';

const label = (name: string, count: number): string => `${name} ${String(count)}`;

/** Reference data of the record in tabs with counts; tabs without data are left out. */
export function ReferenceTabs({ review }: { readonly review: PublishedReview }): ReactNode {
  const dossier = useQuery(dossierQueries.published(useDossierRepository(), review.slug));
  if (dossier.isPending) {
    return <Skeleton label="Loading the reference" lines={8} />;
  }
  if (dossier.isError) {
    return dossier.error instanceof DossierNotFoundError ? (
      <p className={styles.muted}>No reference data for this record.</p>
    ) : (
      <ErrorState
        title="Could not load the reference"
        message={getErrorMessage(dossier.error)}
        onRetry={() => void dossier.refetch()}
      />
    );
  }
  return <Tabs label="Reference" variant="secondary" items={tabItems(review, dossier.data)} />;
}

function TextsTab({ dossier }: { readonly dossier: PublicDossier }): ReactNode {
  const texts = dossier.texts ?? [];
  const links = dossier.review_links ?? [];
  return (
    <div className={styles.stack}>
      {texts.length > 0 && <TextList texts={texts} />}
      {links.length > 0 && <ReviewLinksList links={links} />}
    </div>
  );
}

function tabItems(review: PublishedReview, dossier: PublicDossier): TabItem[] {
  const counts = referenceCounts(dossier);
  const optional: (TabItem & { readonly count: number })[] = [
    {
      value: 'tags',
      label: label('Tags', counts.tags),
      count: counts.tags,
      content: <TagGroups tags={dossier.tags ?? []} />,
    },
    {
      value: 'credits',
      label: label('Credits', counts.credits),
      count: counts.credits,
      content: <CreditsList credits={dossier.credits ?? []} />,
    },
    {
      value: 'related',
      label: label('Related', counts.related),
      count: counts.related,
      content: <RelationsList relations={dossier.relations ?? []} />,
    },
    {
      value: 'texts',
      label: label('Texts', counts.texts),
      count: counts.texts,
      content: <TextsTab dossier={dossier} />,
    },
    {
      value: 'links',
      label: label('Links', counts.links),
      count: counts.links,
      content: <LinksList links={dossier.links ?? []} />,
    },
  ];
  return [
    {
      value: 'overview',
      label: 'Overview',
      content: <OverviewTab review={review} dossier={dossier} />,
    },
    ...optional.filter((item) => item.count > 0),
  ];
}
