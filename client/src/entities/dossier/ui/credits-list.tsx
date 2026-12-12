import type { ReactNode } from 'react';

import type { Credit } from '../model/dossier';

import { EmptyNote } from './empty-note';
import { FactList } from './fact-list';
import { FactRow } from './fact-row';
import { SourceList } from './source-list';

/** People and groups with their roles. */
export function CreditsList({ credits }: { readonly credits: readonly Credit[] }): ReactNode {
  if (credits.length === 0) {
    return <EmptyNote>No credits.</EmptyNote>;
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
