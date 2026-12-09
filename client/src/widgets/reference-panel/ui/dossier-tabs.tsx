import type { ReactNode } from 'react';

import type { Dossier } from '@/entities/dossier';
import type { Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { addHashtag } from '@/features/edit-tech-part';
import { Tabs } from '@/shared/ui';
import type { TabItem } from '@/shared/ui';

import { CreditsList } from './credits-list';
import { ErrorsList } from './errors-list';
import { LinksList } from './links-list';
import { MetricsList } from './metrics-list';
import { OverviewTab } from './overview-tab';
import { RelationsList } from './relations-list';
import { ReviewLinksList } from './review-links-list';
import { TagsTab } from './tags-tab';
import { TextsTab } from './texts-tab';

import styles from './reference-panel.module.css';

type ListKey =
  'tags' | 'texts' | 'credits' | 'metrics' | 'relations' | 'review_links' | 'links' | 'errors';

function list<K extends ListKey>(dossier: Dossier, key: K): NonNullable<Dossier[K]> {
  return dossier[key] ?? ([] as NonNullable<Dossier[K]>);
}

function count(label: string, items: readonly unknown[]): string {
  return items.length === 0 ? label : `${label} ${String(items.length)}`;
}

/** The dossier in tabs, with the time of its last automatic update below. */
export function DossierTabs({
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
        Updated automatically, {new Date(dossier.generated_at).toLocaleString('en-GB')}
      </p>
    </div>
  );
}
