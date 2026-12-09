import { EditorContent } from '@tiptap/react';
import type { ReactNode } from 'react';

import type { ReviewBody } from '@/entities/review';

import { useBodyEditor } from '../model/use-body-editor';

import { FormattingToolbar } from './formatting-toolbar';
import { LinkDialog } from './link-dialog';

import styles from './review-body-editor.module.css';

export interface ReviewBodyEditorProps {
  /** Content when the editor mounts; remount with a new `key` to load other content. */
  readonly initialBody: ReviewBody | null;
  readonly onChange: (body: ReviewBody) => void;
  readonly disabled?: boolean;
  /** Controls at the right edge of the toolbar row, such as the post format. */
  readonly toolbarEnd?: ReactNode;
}

/** WYSIWYG editor limited to Telegram formatting, with a toolbar and keyboard shortcuts. */
export function ReviewBodyEditor({
  initialBody,
  onChange,
  disabled = false,
  toolbarEnd,
}: ReviewBodyEditorProps): ReactNode {
  const body = useBodyEditor({
    initialBody,
    onChange,
    disabled,
    contentClass: styles.content,
    spoilerClass: styles.spoiler,
  });

  return (
    <div className={styles.root}>
      <div className={styles.toolbarRow}>
        <FormattingToolbar
          editor={body.editor}
          state={body.state}
          disabled={disabled}
          onLink={body.openLink}
        />
        {toolbarEnd}
      </div>
      <EditorContent editor={body.editor} className={styles.editor} />
      <LinkDialog
        open={body.linkUrl !== null}
        initialUrl={body.linkUrl ?? ''}
        onClose={body.closeLink}
        onRemove={body.removeLink}
        onSubmit={body.submitLink}
      />
    </div>
  );
}
