import type { ReactNode } from 'react';

import { FactList, FactRow, SourceList } from '@/entities/dossier';
import type { ReviewLink } from '@/entities/dossier';

import { Empty } from './empty';
import { ExternalLink } from './external-link';

/** Pages with reviews of the record. */
export function ReviewLinksList({ links }: { readonly links: readonly ReviewLink[] }): ReactNode {
  if (links.length === 0) {
    return <Empty>No review links.</Empty>;
  }
  return (
    <FactList>
      {links.map((link) => (
        <FactRow key={link.url} label="Review" detail={<SourceList sources={link.sources} />}>
          <ExternalLink url={link.url}>{link.publication ?? link.url}</ExternalLink>
        </FactRow>
      ))}
    </FactList>
  );
}
