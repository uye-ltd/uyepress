import type { ReactNode } from 'react';

import { humanize } from '../lib/format';
import { isRecordIdentity } from '../model/dossier';
import type { Identity, LabelRef, RecordIdentity, SourcedStr } from '../model/dossier';

import { FactRow } from './fact-row';
import { SourceList } from './source-list';

function Sourced({
  label,
  fact,
}: {
  readonly label: string;
  readonly fact: SourcedStr | null | undefined;
}): ReactNode {
  if (fact === null || fact === undefined) {
    return null;
  }
  return (
    <FactRow label={label} detail={<SourceList sources={fact.sources} />}>
      {fact.value}
    </FactRow>
  );
}

function LabelFact({
  label,
  first,
}: {
  readonly label: LabelRef;
  readonly first: boolean;
}): ReactNode {
  const catalog = label.catalog_number ?? null;
  return (
    <FactRow label={first ? 'Label' : ''} detail={<SourceList sources={label.sources} />}>
      {catalog === null ? label.name : `${label.name} · ${catalog}`}
    </FactRow>
  );
}

function versionText(identity: RecordIdentity): string | null {
  const kind = identity.version?.kind ?? 'original';
  if (kind === 'original') {
    return null;
  }
  const detail = identity.version?.detail ?? null;
  return detail === null ? humanize(kind) : `${humanize(kind)} (${detail})`;
}

function RecordFacts({ identity }: { readonly identity: RecordIdentity }): ReactNode {
  const version = versionText(identity);
  return (
    <>
      <Sourced label="Artist" fact={identity.artist} />
      <Sourced label="Title" fact={identity.title} />
      <Sourced label="Date" fact={identity.date} />
      {(identity.labels ?? []).map((label, index) => (
        <LabelFact key={`${label.name}-${String(index)}`} label={label} first={index === 0} />
      ))}
      {version !== null && <FactRow label="Version">{version}</FactRow>}
    </>
  );
}

/** Rows of the identity: record or artist or label facts with their sources. */
export function IdentityFacts({ identity }: { readonly identity: Identity }): ReactNode {
  if (isRecordIdentity(identity)) {
    return <RecordFacts identity={identity} />;
  }
  return (
    <>
      <Sourced label="Name" fact={identity.name} />
      <Sourced label="Country" fact={identity.country} />
      <Sourced label="Begin" fact={identity.begin} />
    </>
  );
}
