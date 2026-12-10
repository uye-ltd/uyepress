import { useState } from 'react';
import type { ReactNode } from 'react';

import { SourceList } from '@/entities/dossier';
import type { Text } from '@/entities/dossier';
import { Badge, Button } from '@/shared/ui';

import { humanize } from '../lib/format';

import { Empty } from './empty';

import styles from './reference-panel.module.css';

/** Length after which a text is collapsed. */
const COLLAPSE_AT = 600;

function joined(parts: readonly (string | null | undefined)[], separator: string): string {
  return parts.filter((part) => part !== null && part !== undefined && part !== '').join(separator);
}

function TextHeader({
  text,
  heading,
}: {
  readonly text: Text;
  readonly heading: string;
}): ReactNode {
  const rating = text.rating?.text ?? null;
  const meta = joined([text.author, text.date], ', ');
  return (
    <>
      <header className={styles.textHeader}>
        <Badge>{humanize(text.kind)}</Badge>
        {heading !== '' && (
          <span className={styles.textTitle} data-selectable>
            {heading}
          </span>
        )}
        {rating !== null && <Badge tone="info">{rating}</Badge>}
      </header>
      {meta !== '' && (
        <p className={styles.muted} data-selectable>
          {meta}
        </p>
      )}
    </>
  );
}

function TextItem({ text }: { readonly text: Text }): ReactNode {
  const [expanded, setExpanded] = useState(false);
  const long = text.body.length > COLLAPSE_AT;
  const heading = joined([text.publication, text.title], ' · ');
  const collapsed = long && !expanded;
  return (
    <article className={styles.text} aria-label={heading === '' ? humanize(text.kind) : heading}>
      <TextHeader text={text} heading={heading} />
      <p className={styles.textBody} data-selectable>
        {collapsed ? `${text.body.slice(0, COLLAPSE_AT).trimEnd()}…` : text.body}
      </p>
      <footer className={styles.textFooter}>
        <SourceList sources={text.sources} />
        {long && (
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            onClick={() => {
              setExpanded(!expanded);
            }}
          >
            {expanded ? 'Show less' : 'Show more'}
          </Button>
        )}
      </footer>
    </article>
  );
}

/** Reviews, editorial notes, wiki articles, and other texts about the record. */
export function TextsTab({ texts }: { readonly texts: readonly Text[] }): ReactNode {
  if (texts.length === 0) {
    return <Empty>No texts.</Empty>;
  }
  return (
    <div className={styles.stack}>
      {texts.map((text, index) => (
        <TextItem key={`${text.kind}-${String(index)}`} text={text} />
      ))}
    </div>
  );
}
