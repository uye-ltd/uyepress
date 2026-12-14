import type { PublicPartReference } from '@/shared/api';

import type { Dossier, PublicDossier } from './dossier';

/** Port for reading dossiers; implementations throw `DossierNotFoundError` when there is none. */
export interface DossierRepository {
  get(reviewId: string): Promise<Dossier>;
  /** The public part of the dossier of a published review, by its slug. */
  getPublished(slug: string): Promise<PublicDossier>;
  getParts(slug: string): Promise<readonly PublicPartReference[]>;
}
