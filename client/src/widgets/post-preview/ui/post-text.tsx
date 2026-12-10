import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';

import type { PostEntity } from '@/entities/review';

import { toPostNodes } from '../lib/entity-tree';
import type { PostNode } from '../lib/entity-tree';

import styles from './post-preview.module.css';

function Spoiler({ children }: { readonly children: ReactNode }): ReactNode {
  const [revealed, setRevealed] = useState(false);
  if (revealed) {
    return <span className={styles.spoilerRevealed}>{children}</span>;
  }
  return (
    <span
      role="button"
      tabIndex={0}
      aria-label="Spoiler, select to reveal"
      className={styles.spoiler}
      onClick={() => {
        setRevealed(true);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          setRevealed(true);
        }
      }}
    >
      <span aria-hidden="true">{children}</span>
    </span>
  );
}

const RENDERERS: Record<
  PostEntity['type'],
  (children: ReactNode, entity: PostEntity) => ReactNode
> = {
  bold: (children) => <strong>{children}</strong>,
  italic: (children) => <em>{children}</em>,
  underline: (children) => <u>{children}</u>,
  strikethrough: (children) => <s>{children}</s>,
  code: (children) => <code className={styles.code}>{children}</code>,
  spoiler: (children) => <Spoiler>{children}</Spoiler>,
  blockquote: (children) => <blockquote className={styles.quote}>{children}</blockquote>,
  text_link: (children, entity) => (
    <a
      className={styles.link}
      href={entity.url ?? undefined}
      target="_blank"
      rel="noreferrer"
      draggable={false}
    >
      {children}
    </a>
  ),
};

function renderNodes(nodes: readonly PostNode[]): ReactNode[] {
  return nodes.map((node) =>
    node.kind === 'text' ? (
      node.text
    ) : (
      <Fragment key={`${node.entity.type}:${String(node.entity.offset)}`}>
        {RENDERERS[node.entity.type](renderNodes(node.children), node.entity)}
      </Fragment>
    ),
  );
}

/** Post text with its Telegram entities as formatting; spoilers reveal on click. */
export function PostText({
  text,
  entities,
}: {
  readonly text: string;
  readonly entities: readonly PostEntity[];
}): ReactNode {
  return (
    <div className={styles.text} data-selectable>
      {renderNodes(toPostNodes(text, entities))}
    </div>
  );
}
