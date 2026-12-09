import type { ReactNode } from 'react';

import { FactList, FactRow } from '@/entities/dossier';
import type { AdapterError } from '@/entities/dossier';
import { Badge } from '@/shared/ui';

import { humanize } from '../lib/format';

import { Empty } from './empty';
import { ExternalLink } from './external-link';

/** Sources that did not answer or answered in part, and why. */
export function ErrorsList({ errors }: { readonly errors: readonly AdapterError[] }): ReactNode {
  if (errors.length === 0) {
    return <Empty>Every source answered.</Empty>;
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
