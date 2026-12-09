export { createHttpDossierRepository } from './api/http-dossier-repository';
export {
  type AdapterError,
  type Credit,
  type Discrepancy,
  type Dossier,
  DossierNotFoundError,
  type ExternalId,
  type Identity,
  isRecordIdentity,
  type LabelRef,
  type Link,
  type Metric,
  type Provenance,
  type RecordIdentity,
  type Relation,
  type ReviewLink,
  type SourcedStr,
  type Tag,
  type Text,
} from './model/dossier';
export { dossierKeys, dossierQueries } from './model/queries';
export type { DossierRepository } from './model/repository';
export { DossierRepositoryProvider, useDossierRepository } from './model/repository-context';
export { FactList } from './ui/fact-list';
export { FactRow, type FactRowProps } from './ui/fact-row';
export { SourceList } from './ui/source-list';
