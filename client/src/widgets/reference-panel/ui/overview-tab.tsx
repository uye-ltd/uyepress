import type { ReactNode } from 'react';

import { FactRow, isRecordIdentity, SourceList } from '@/entities/dossier';
import type {
  Discrepancy,
  Dossier,
  ExternalId,
  Identity,
  LabelRef,
  RecordIdentity,
  SourcedStr,
} from '@/entities/dossier';

import { humanize } from '../lib/format';

import styles from './reference-panel.module.css';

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

function IdentityFacts({ identity }: { readonly identity: Identity }): ReactNode {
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

function Discrepancies({ items }: { readonly items: readonly Discrepancy[] }): ReactNode {
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-label="Discrepancies" className={styles.section}>
      <h3 className={styles.sectionTitle}>Discrepancies</h3>
      <dl className={styles.facts}>
        {items.map((discrepancy) => (
          <FactRow key={discrepancy.field} label={humanize(discrepancy.field)}>
            <span className={styles.values}>
              {discrepancy.values.map((value, index) => (
                <span key={`${value.value}-${String(index)}`} className={styles.value}>
                  {value.value} <SourceList sources={value.sources} />
                </span>
              ))}
            </span>
          </FactRow>
        ))}
      </dl>
    </section>
  );
}

function ExternalIds({ items }: { readonly items: readonly ExternalId[] }): ReactNode {
  if (items.length === 0) {
    return null;
  }
  return (
    <section aria-label="External IDs" className={styles.section}>
      <h3 className={styles.sectionTitle}>External IDs</h3>
      <dl className={styles.facts}>
        {items.map((id) => (
          <FactRow
            key={`${id.kind}-${id.value}`}
            label={humanize(id.kind)}
            detail={<SourceList sources={id.sources} />}
          >
            <code className={styles.code}>{id.value}</code>
          </FactRow>
        ))}
      </dl>
    </section>
  );
}

/** Identity of the record: names, date, labels, disagreements between sources, and external IDs. */
export function OverviewTab({ dossier }: { readonly dossier: Dossier }): ReactNode {
  const { identity } = dossier;
  return (
    <div className={styles.stack}>
      <dl className={styles.facts}>
        <IdentityFacts identity={identity} />
      </dl>
      <Discrepancies items={identity.discrepancies ?? []} />
      <ExternalIds items={identity.external_ids ?? []} />
    </div>
  );
}
