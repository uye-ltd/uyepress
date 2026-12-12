import type { ReactNode } from 'react';

import { humanize } from '../lib/format';
import type { Relation } from '../model/dossier';

import { EmptyNote } from './empty-note';
import { ExternalLink } from './external-link';
import { FactList } from './fact-list';
import { FactRow } from './fact-row';
import { SourceList } from './source-list';

/** Entities the record is connected to. */
export function RelationsList({
  relations,
}: {
  readonly relations: readonly Relation[];
}): ReactNode {
  if (relations.length === 0) {
    return <EmptyNote>No relations.</EmptyNote>;
  }
  return (
    <FactList>
      {relations.map(({ kind, target, sources }, index) => (
        <FactRow
          key={`${kind}-${target.name}-${String(index)}`}
          label={humanize(kind)}
          note={`${humanize(target.type)}${target.date === null || target.date === undefined ? '' : `, ${target.date}`}`}
          detail={<SourceList sources={sources} />}
        >
          <ExternalLink url={target.url}>
            {target.artist === null || target.artist === undefined ? '' : `${target.artist} — `}
            {target.name}
          </ExternalLink>
        </FactRow>
      ))}
    </FactList>
  );
}
