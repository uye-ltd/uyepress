import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import {
  CreditsList,
  dossierQueries,
  FactList,
  FactRow,
  IdentityFacts,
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
import { ErrorState, SectionLabel, Skeleton } from '@/shared/ui';

import { mergePartFacts } from '../lib/part-facts';

import styles from './reader-panel.module.css';

/** Reference dossiers in release order, with shared tags and service links. */
export function PartReferences({ review }: { readonly review: PublishedReview }): ReactNode {
  const query = useQuery(dossierQueries.parts(useDossierRepository(), review.slug));
  if (query.isPending) {
    return <Skeleton label="Loading the reference" lines={8} />;
  }
  if (query.isError) {
    return (
      <ErrorState
        title="Could not load the reference"
        message={getErrorMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const dossiers = new Map(query.data.map(({ part_index, dossier }) => [part_index, dossier]));
  const tags = mergePartFacts(
    query.data.map(({ dossier }) => dossier?.tags ?? []),
    (tag) => JSON.stringify([tag.kind, tag.name.trim().toLowerCase()]),
  );
  const links = mergePartFacts(
    query.data.map(({ dossier }) => dossier?.links ?? []),
    (link) => link.url,
  );
  return (
    <div className={styles.stack}>
      {(review.parts ?? []).map((part) => (
        <PartFacts part={part} dossier={dossiers.get(part.part_index)} key={part.part_index} />
      ))}
      {tags.facts.length > 0 && (
        <section>
          <SectionLabel>Tags</SectionLabel>
          <TagGroups tags={tags.facts} sourceCount={tags.count} />
        </section>
      )}
      {links.facts.length > 0 && (
        <section>
          <SectionLabel>Links</SectionLabel>
          <LinksList links={links.facts} sourceCount={links.count} />
        </section>
      )}
    </div>
  );
}

type ReleasePart = NonNullable<PublishedReview['parts']>[number];

function PartFacts({
  part,
  dossier,
}: {
  readonly part: ReleasePart;
  readonly dossier?: PublicDossier | null | undefined;
}): ReactNode {
  return (
    <section className={styles.partFacts}>
      <h3 data-selectable>{`Part ${String(part.part_index)}: ${part.artist} — ${part.title}`}</h3>
      {dossier === null || dossier === undefined ? (
        <FactList>
          {part.year !== null && <FactRow label="Year">{String(part.year)}</FactRow>}
          {part.label !== null && <FactRow label="Label">{part.label}</FactRow>}
        </FactList>
      ) : (
        <DossierFacts dossier={dossier} />
      )}
    </section>
  );
}

function DossierFacts({ dossier }: { readonly dossier: PublicDossier }): ReactNode {
  const { credits = [], relations = [] } = dossier;
  return (
    <>
      <FactList>
        <IdentityFacts identity={dossier.identity} />
      </FactList>
      {credits.length > 0 && <CreditsList credits={credits} />}
      {relations.length > 0 && <RelationsList relations={relations} />}
      <DossierTexts dossier={dossier} />
    </>
  );
}

function DossierTexts({ dossier }: { readonly dossier: PublicDossier }): ReactNode {
  const { texts = [], review_links: reviewLinks = [] } = dossier;
  return (
    <>
      {texts.length > 0 && <TextList texts={texts} />}
      {reviewLinks.length > 0 && <ReviewLinksList links={reviewLinks} />}
    </>
  );
}
