import type { Editor } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';

import { MARKS, toggleMark } from '@/features/edit-review-body/model/marks';
import type { MarkName } from '@/features/edit-review-body/model/marks';

const COMMANDS: Record<MarkName, string> = {
  bold: 'toggleBold',
  italic: 'toggleItalic',
  underline: 'toggleUnderline',
  strike: 'toggleStrike',
  spoiler: 'toggleSpoiler',
  code: 'toggleCode',
};

describe('toggleMark', () => {
  it.each(MARKS.map((item) => item.mark))('runs the %s command on the focused editor', (mark) => {
    const run = vi.fn();
    const chain = Object.fromEntries(
      Object.values(COMMANDS).map((name) => [name, () => ({ run })]),
    );
    const focus = vi.fn(() => chain);
    const editor = { chain: () => ({ focus }) } as unknown as Editor;
    const spy = vi.spyOn(chain, COMMANDS[mark]);

    toggleMark(editor, mark);

    expect(focus).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
