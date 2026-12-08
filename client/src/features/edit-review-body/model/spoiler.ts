import { Mark, mergeAttributes } from '@tiptap/core';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    spoiler: {
      /** Toggles the spoiler mark on the selection. */
      toggleSpoiler: () => ReturnType;
    };
  }
}

/** Telegram spoiler: text hidden until the reader taps it. */
export const Spoiler = Mark.create<{ HTMLAttributes: Record<string, string> }>({
  name: 'spoiler',

  addOptions() {
    return { HTMLAttributes: {} };
  },

  parseHTML() {
    return [{ tag: 'span[data-spoiler]' }, { tag: 'tg-spoiler' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { 'data-spoiler': '' }),
      0,
    ];
  },

  addCommands() {
    return {
      toggleSpoiler:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-p': () => this.editor.commands.toggleSpoiler(),
      'Mod-Shift-s': () => this.editor.commands.toggleSpoiler(),
    };
  },
});
