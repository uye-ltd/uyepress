import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { Relation } from '@/entities/dossier';

import { humanize } from '../lib/format';

import { Empty } from './empty';
import { ExternalLink } from './external-link';

/** Entities the record is connected to. */
export function RelationsList({
  relations,
}: {
  readonly relations: readonly Relation[];
}): ReactNode {
  if (relations.length === 0) {
    return <Empty>No relations.</Empty>;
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
