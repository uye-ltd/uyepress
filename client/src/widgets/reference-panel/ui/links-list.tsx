import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { Link } from '@/entities/dossier';

import { humanize } from '../lib/format';

import { Empty } from './empty';
import { ExternalLink } from './external-link';

/** Pages of the record and its artist on services. */
export function LinksList({ links }: { readonly links: readonly Link[] }): ReactNode {
  if (links.length === 0) {
    return <Empty>No links.</Empty>;
  }
  return (
    <FactList>
      {links.map((link) => (
        <FactRow
          key={link.url}
          label={humanize(link.target)}
          detail={<SourceList sources={link.sources} />}
        >
          <ExternalLink url={link.url}>{humanize(link.service)}</ExternalLink>
        </FactRow>
      ))}
    </FactList>
  );
}
