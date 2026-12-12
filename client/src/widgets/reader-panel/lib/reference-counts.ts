import type { PublicDossier } from '@/entities/dossier';

const size = (items: readonly unknown[] | undefined): number => items?.length ?? 0;

/** Number of items of each reference tab; the overview always shows. */
export function referenceCounts(dossier: PublicDossier) {
  return {
    tags: size(dossier.tags),
    credits: size(dossier.credits),
    related: size(dossier.relations),
    texts: size(dossier.texts) + size(dossier.review_links),
    links: size(dossier.links),
  };
}
