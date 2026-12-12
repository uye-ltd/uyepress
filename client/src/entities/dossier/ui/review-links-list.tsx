import type { ReactNode } from 'react';

import type { ReviewLink } from '../model/dossier';

import { EmptyNote } from './empty-note';
import { ExternalLink } from './external-link';
import { FactList } from './fact-list';
import { FactRow } from './fact-row';
import { SourceList } from './source-list';

/** Pages with reviews of the record. */
export function ReviewLinksList({ links }: { readonly links: readonly ReviewLink[] }): ReactNode {
  if (links.length === 0) {
    return <EmptyNote>No review links.</EmptyNote>;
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
