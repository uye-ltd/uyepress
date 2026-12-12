import type { ReactNode } from 'react';

import { humanize } from '../lib/format';
import type { Link } from '../model/dossier';

import { EmptyNote } from './empty-note';
import { ExternalLink } from './external-link';
import { FactList } from './fact-list';
import { FactRow } from './fact-row';
import { SourceList } from './source-list';

/** Pages of the record and its artist on services. */
export function LinksList({ links }: { readonly links: readonly Link[] }): ReactNode {
  if (links.length === 0) {
    return <EmptyNote>No links.</EmptyNote>;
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
