import type { Editor } from '@tiptap/react';
import type { ReactNode } from 'react';

import { Icon, Toolbar, ToolbarButton } from '@/shared/ui';

import { MARKS, MOD, toggleMark } from '../model/marks';
import type { FormattingState } from '../model/use-body-editor';

import styles from './formatting-toolbar.module.css';

export interface FormattingToolbarProps {
  readonly editor: Editor;
  readonly state: FormattingState;
  readonly disabled: boolean;
  readonly onLink: () => void;
}

/** Buttons for the formats Telegram supports, plus link and quote. */
export function FormattingToolbar({
  editor,
  state,
  disabled,
  onLink,
}: FormattingToolbarProps): ReactNode {
  return (
    <Toolbar label="Formatting">
      {MARKS.map((item) => (
        <ToolbarButton
          key={item.mark}
          label={item.label}
          shortcut={item.shortcut}
          pressed={state[item.mark]}
          disabled={disabled}
          onClick={() => {
            toggleMark(editor, item.mark);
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
      <ToolbarButton
        label="Link"
        shortcut={`${MOD}K`}
        pressed={state.link}
        disabled={disabled}
        onClick={onLink}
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
  );
}
