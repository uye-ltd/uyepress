import { DossierNotFoundError } from '@/entities/dossier';
import type { Dossier, DossierRepository, PublicDossier } from '@/entities/dossier';
import { createDossierFixture } from '@/shared/mocks';

/** Sample dossier of Daniel Crommie — Animosity. */
export function makeDossier(): Dossier {
  return createDossierFixture('Daniel Crommie', 'Animosity', '2026-01-01T00:00:00.000Z');
}

/** In-memory `DossierRepository`: dossiers by review ID, and public ones by slug. */
export function createFakeDossierRepository(
  dossiers: Readonly<Record<string, Dossier>> = {},
  published: Readonly<Record<string, PublicDossier>> = {},
): DossierRepository {
  return {
    getPublished: (slug) =>
      Promise.resolve().then(() => {
        const dossier = published[slug];
        if (dossier === undefined) {
          throw new DossierNotFoundError(slug);
        }
        return dossier;
      }),
    get: (reviewId) =>
      Promise.resolve().then(() => {
        const dossier = dossiers[reviewId];
        if (dossier === undefined) {
          throw new DossierNotFoundError(reviewId);
        }
        return dossier;
      }),
  };
}
