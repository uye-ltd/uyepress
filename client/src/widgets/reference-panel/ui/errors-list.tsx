import type { ReactNode } from 'react';

import { EmptyNote, ExternalLink, FactList, FactRow, humanize } from '@/entities/dossier';
import type { AdapterError } from '@/entities/dossier';
import { Badge } from '@/shared/ui';

/** Sources that did not answer or answered in part, and why. */
export function ErrorsList({ errors }: { readonly errors: readonly AdapterError[] }): ReactNode {
  if (errors.length === 0) {
    return <EmptyNote>Every source answered.</EmptyNote>;
  }
  return (
    <FactList>
      {errors.map((error, index) => (
        <FactRow
          key={`${error.source}-${String(index)}`}
          label="Source"
          note={error.reason}
          detail={
            <Badge
              tone={error.kind === 'failed' || error.kind === 'timeout' ? 'danger' : 'warning'}
            >
              {humanize(error.kind)}
            </Badge>
          }
        >
          <ExternalLink url={error.url}>{error.source}</ExternalLink>
        </FactRow>
      ))}
    </FactList>
  );
}
