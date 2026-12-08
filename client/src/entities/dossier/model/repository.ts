import type { Dossier } from './dossier';

/** Port for reading dossiers; implementations throw `DossierNotFoundError` until a lookup completes. */
export interface DossierRepository {
  get(reviewId: string): Promise<Dossier>;
}
