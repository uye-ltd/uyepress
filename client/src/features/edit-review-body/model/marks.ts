import type { Editor } from '@tiptap/react';

/** Modifier key shown in shortcut hints. */
export const MOD =
  typeof navigator !== 'undefined' && /mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';

/** Inline formats of the toolbar, with their labels, shortcuts, and glyph or icon. */
export const MARKS = [
  { mark: 'bold', label: 'Bold', shortcut: `${MOD}B`, text: 'B' },
  { mark: 'italic', label: 'Italic', shortcut: `${MOD}I`, text: 'I' },
  { mark: 'underline', label: 'Underline', shortcut: `${MOD}U`, text: 'U' },
  { mark: 'strike', label: 'Strikethrough', shortcut: `${MOD}Shift+X`, text: 'S' },
  { mark: 'spoiler', label: 'Spoiler', shortcut: `${MOD}Shift+P`, icon: 'spoiler' },
  { mark: 'code', label: 'Monospace', shortcut: `${MOD}E`, icon: 'code' },
] as const;

export type MarkName = (typeof MARKS)[number]['mark'];

/** Toggles an inline format on the selection and keeps focus in the editor. */
export function toggleMark(editor: Editor, mark: MarkName): void {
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
