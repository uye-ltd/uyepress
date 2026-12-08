import type { Extensions } from '@tiptap/core';
import { Blockquote } from '@tiptap/extension-blockquote';
import { Strike } from '@tiptap/extension-strike';
import { StarterKit } from '@tiptap/starter-kit';

import { Spoiler } from './spoiler';

// Telegram's shortcut for strikethrough; TipTap's default Mod-Shift-s marks a spoiler here.
const TelegramStrike = Strike.extend({
  addKeyboardShortcuts() {
    return { 'Mod-Shift-x': () => this.editor.commands.toggleStrike() };
  },
});

// A Telegram quote holds paragraphs only, never nested quotes.
const ParagraphQuote = Blockquote.extend({ content: 'paragraph+' });

/**
 * Editor schema limited to Telegram formatting: paragraphs, quotes, line breaks, and the marks
 * bold, italic, underline, strike, code, spoiler, and link. Pasted content outside it is dropped.
 */
export function createBodyExtensions({ spoilerClass }: { spoilerClass: string }): Extensions {
  return [
    StarterKit.configure({
      heading: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      codeBlock: false,
      horizontalRule: false,
      blockquote: false,
      strike: false,
      code: { HTMLAttributes: {} },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        protocols: ['tg'],
        HTMLAttributes: { rel: 'noopener noreferrer', target: null },
      },
    }),
    ParagraphQuote,
    TelegramStrike,
    Spoiler.configure({ HTMLAttributes: { class: spoilerClass } }),
  ];
}
