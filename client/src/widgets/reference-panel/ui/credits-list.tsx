import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { Credit } from '@/entities/dossier';

import { Empty } from './empty';

/** People and groups with their roles. */
export function CreditsList({ credits }: { readonly credits: readonly Credit[] }): ReactNode {
  if (credits.length === 0) {
    return <Empty>No credits.</Empty>;
  }
  return (
    <FactList>
      {credits.map((credit, index) => (
        <FactRow
          key={`${credit.name}-${credit.role}-${String(index)}`}
          label={credit.role}
          note={credit.detail}
          detail={<SourceList sources={credit.sources} />}
        >
          {credit.name}
        </FactRow>
      ))}
    </FactList>
  );
}
