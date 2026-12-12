import type {
  AdapterError,
  Credit,
  Discrepancy,
  Dossier as DossierDto,
  ExternalId,
  Identity,
  LabelRef,
  Link,
  Metric,
  Provenance,
  PublicDossier as PublicDossierDto,
  RecordIdentity,
  Relation,
  ReviewLink,
  SourcedStr,
  Tag,
  Text,
} from '@/shared/api';

/** Everything deadwax knows about a record, with the source of every fact. */
export type Dossier = DossierDto;

/** The reference data a reader sees: the dossier without errors, metrics, and identity IDs. */
export type PublicDossier = PublicDossierDto;

export type {
  AdapterError,
  Credit,
  Discrepancy,
  ExternalId,
  Identity,
  LabelRef,
  Link,
  Metric,
  Provenance,
  RecordIdentity,
  Relation,
  ReviewLink,
  SourcedStr,
  Tag,
  Text,
};

/** Whether the identity is of a track or album rather than an artist or label. */
export function isRecordIdentity(identity: Identity): identity is RecordIdentity {
  return identity.kind !== 'artist' && identity.kind !== 'label';
}

/** Raised when a review has no dossier yet: its lookup has not completed. */
export class DossierNotFoundError extends Error {
  override readonly name = 'DossierNotFoundError';
  readonly reviewId: string;

  constructor(reviewId: string) {
    super(`Review ${reviewId} has no dossier`);
    this.reviewId = reviewId;
  }
}
