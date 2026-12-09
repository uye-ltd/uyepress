import { useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { useState } from 'react';

import type { ReviewBody } from '@/entities/review';

import { toEditorContent, toReviewBody } from './body';
import { createBodyExtensions } from './extensions';
import type { MarkName } from './marks';

/** Which formats are active at the cursor, and the link under it. */
export type FormattingState = Record<MarkName | 'link' | 'blockquote', boolean> & {
  readonly href: string;
};

export interface BodyEditorOptions {
  readonly initialBody: ReviewBody | null;
  readonly onChange: (body: ReviewBody) => void;
  readonly disabled: boolean;
  /** CSS classes of the editable area and of spoiler text. */
  readonly contentClass: string;
  readonly spoilerClass: string;
}

export interface BodyEditor {
  readonly editor: Editor;
  readonly state: FormattingState;
  /** URL in the link dialog, or `null` while it is closed. */
  readonly linkUrl: string | null;
  readonly openLink: () => void;
  readonly closeLink: () => void;
  readonly removeLink: () => void;
  readonly submitLink: (href: string) => void;
}

/** Tiptap editor limited to Telegram formatting, with its toolbar state and link dialog. */
export function useBodyEditor({
  initialBody,
  onChange,
  disabled,
  contentClass,
  spoilerClass,
}: BodyEditorOptions): BodyEditor {
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const editor = useEditor({
    extensions: createBodyExtensions({ spoilerClass }),
    content: toEditorContent(initialBody),
    editable: !disabled,
    editorProps: {
      attributes: {
        class: contentClass,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Review text',
      },
      handleKeyDown: (view, event) => {
        if (
          (event.metaKey || event.ctrlKey) &&
          !event.shiftKey &&
          event.key.toLowerCase() === 'k'
        ) {
          event.preventDefault();
          const href: unknown = view.state.selection.$from
            .marks()
            .find((mark) => mark.type.name === 'link')?.attrs['href'];
          setLinkUrl(typeof href === 'string' ? href : '');
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: current }) => {
      onChange(toReviewBody(current.getJSON()));
    },
  });

  const state = useEditorState({
    editor,
    selector: ({ editor: current }): FormattingState => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      spoiler: current.isActive('spoiler'),
      code: current.isActive('code'),
      link: current.isActive('link'),
      blockquote: current.isActive('blockquote'),
      href: String(current.getAttributes('link')['href'] ?? ''),
    }),
  });

  return {
    editor,
    state,
    linkUrl,
    openLink: () => {
      setLinkUrl(state.href);
    },
    closeLink: () => {
      setLinkUrl(null);
      editor.commands.focus();
    },
    removeLink: () => {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkUrl(null);
    },
    submitLink: (href) => {
      const chain = editor.chain().focus().extendMarkRange('link');
      if (editor.state.selection.empty && !editor.isActive('link')) {
        chain
          .insertContent({
            type: 'text',
            text: href,
            marks: [{ type: 'link', attrs: { href } }],
          })
          .run();
      } else {
        chain.setLink({ href }).run();
      }
      setLinkUrl(null);
    },
  };
}
