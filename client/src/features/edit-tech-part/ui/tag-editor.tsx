import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { Chip, TextField } from '@/shared/ui';

import styles from './tag-editor.module.css';

export interface TagEditorProps {
  readonly tag: string;
  /** Ends editing with the typed text; `refocus` is false when the focus has moved elsewhere. */
  readonly onCommit: (text: string, refocus: boolean) => void;
  readonly onCancel: () => void;
}

/** Inline field that edits a hashtag in the place of its chip. */
export function TagEditor({ tag, onCommit, onCancel }: TagEditorProps): ReactNode {
  const [text, setText] = useState(tag);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const input = root.current?.querySelector('input');
    input?.focus();
    input?.select();
  }, []);

  return (
    <div className={styles.root}>
      {/* Keeps the width of the chip, so a click on a neighbour lands after the blur closes the field. */}
      <div className={styles.sizer} aria-hidden inert>
        <Chip onRemove={onCancel}>#{text}</Chip>
      </div>
      <div ref={root} className={styles.field}>
        <TextField
          label={`Edit #${tag}`}
          hideLabel
          compact
          value={text}
          onChange={setText}
          onBlur={() => {
            onCommit(text, false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ',') {
              event.preventDefault();
              onCommit(text, true);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              onCancel();
            }
          }}
        />
      </div>
    </div>
  );
}
