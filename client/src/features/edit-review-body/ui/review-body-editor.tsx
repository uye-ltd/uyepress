import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { useState } from 'react';
import type { ReactNode } from 'react';

import type { ReviewBody } from '@/entities/review';
import { Icon, Toolbar, ToolbarButton, ToolbarSeparator } from '@/shared/ui';

import { toEditorContent, toReviewBody } from '../model/body';
import { createBodyExtensions } from '../model/extensions';

import { LinkDialog } from './link-dialog';

import styles from './review-body-editor.module.css';

export interface ReviewBodyEditorProps {
  /** Content when the editor mounts; remount with a new `key` to load other content. */
  readonly initialBody: ReviewBody | null;
  readonly onChange: (body: ReviewBody) => void;
  readonly disabled?: boolean;
}

const MOD = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';

const MARKS = [
  { mark: 'bold', label: 'Bold', shortcut: `${MOD}B`, text: 'B' },
  { mark: 'italic', label: 'Italic', shortcut: `${MOD}I`, text: 'I' },
  { mark: 'underline', label: 'Underline', shortcut: `${MOD}U`, text: 'U' },
  { mark: 'strike', label: 'Strikethrough', shortcut: `${MOD}Shift+X`, text: 'S' },
  { mark: 'spoiler', label: 'Spoiler', shortcut: `${MOD}Shift+P`, icon: 'spoiler' },
  { mark: 'code', label: 'Monospace', shortcut: `${MOD}E`, icon: 'code' },
] as const;

type MarkName = (typeof MARKS)[number]['mark'];

function toggle(editor: Editor, mark: MarkName): void {
  const chain = editor.chain().focus();
  switch (mark) {
    case 'bold':
      chain.toggleBold().run();
      return;
    case 'italic':
      chain.toggleItalic().run();
      return;
    case 'underline':
      chain.toggleUnderline().run();
      return;
    case 'strike':
      chain.toggleStrike().run();
      return;
    case 'spoiler':
      chain.toggleSpoiler().run();
      return;
    case 'code':
      chain.toggleCode().run();
  }
}

/** WYSIWYG editor limited to Telegram formatting, with a toolbar and keyboard shortcuts. */
export function ReviewBodyEditor({
  initialBody,
  onChange,
  disabled = false,
}: ReviewBodyEditorProps): ReactNode {
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const editor = useEditor({
    extensions: createBodyExtensions({ spoilerClass: styles.spoiler }),
    content: toEditorContent(initialBody),
    editable: !disabled,
    editorProps: {
      attributes: {
        class: styles.content,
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
    selector: ({ editor: current }) => ({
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

  const closeLink = (): void => {
    setLinkUrl(null);
    editor.commands.focus();
  };

  return (
    <div className={styles.root}>
      <Toolbar label="Formatting">
        {MARKS.map((item) => (
          <ToolbarButton
            key={item.mark}
            label={item.label}
            shortcut={item.shortcut}
            pressed={state[item.mark]}
            disabled={disabled}
            onClick={() => {
              toggle(editor, item.mark);
            }}
          >
            {'icon' in item ? (
              <Icon name={item.icon} size="sm" />
            ) : (
              <span className={styles.icon} data-mark={item.mark} aria-hidden="true">
                {item.text}
              </span>
            )}
          </ToolbarButton>
        ))}
        <ToolbarSeparator />
        <ToolbarButton
          label="Link"
          shortcut={`${MOD}K`}
          pressed={state.link}
          disabled={disabled}
          onClick={() => {
            setLinkUrl(state.href);
          }}
        >
          <Icon name="link" size="sm" />
        </ToolbarButton>
        <ToolbarButton
          label="Quote"
          shortcut={`${MOD}Shift+B`}
          pressed={state.blockquote}
          disabled={disabled}
          onClick={() => {
            editor.chain().focus().toggleBlockquote().run();
          }}
        >
          <Icon name="quote" size="sm" />
        </ToolbarButton>
      </Toolbar>
      <EditorContent editor={editor} className={styles.editor} />
      <LinkDialog
        open={linkUrl !== null}
        initialUrl={linkUrl ?? ''}
        onClose={closeLink}
        onRemove={() => {
          editor.chain().focus().extendMarkRange('link').unsetLink().run();
          setLinkUrl(null);
        }}
        onSubmit={(href) => {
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
        }}
      />
    </div>
  );
}
