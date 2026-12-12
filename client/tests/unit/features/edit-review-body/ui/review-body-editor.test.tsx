import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewBody } from '@/entities/review';
import { ReviewBodyEditor } from '@/features/edit-review-body/ui/review-body-editor';
import { TooltipProvider } from '@/shared/ui';

const body: ReviewBody = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dark ambient' }] }],
};

function renderEditor(initialBody: ReviewBody | null = body) {
  const onChange = vi.fn<(next: ReviewBody) => void>();
  render(
    <TooltipProvider>
      <ReviewBodyEditor initialBody={initialBody} onChange={onChange} />
    </TooltipProvider>,
  );
  return { onChange, textbox: screen.getByRole('textbox', { name: 'Review text' }) };
}

async function selectAll(textbox: HTMLElement): Promise<void> {
  await userEvent.click(textbox);
  await userEvent.keyboard('{Control>}a{/Control}');
}

describe('ReviewBodyEditor', () => {
  it('shows the initial body', () => {
    const { textbox } = renderEditor();

    expect(textbox).toHaveTextContent('Dark ambient');
  });

  it.each([
    ['Bold', 'bold'],
    ['Italic', 'italic'],
    ['Underline', 'underline'],
    ['Strikethrough', 'strike'],
    ['Spoiler', 'spoiler'],
    ['Monospace', 'code'],
  ])('marks the selection with %s', async (label, mark) => {
    const { onChange, textbox } = renderEditor();
    await selectAll(textbox);

    await userEvent.click(screen.getByRole('button', { name: label }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Dark ambient', marks: [{ type: mark }] }],
          },
        ],
      });
    });
    expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('ReviewBodyEditor links and quotes', () => {
  it('links the selection through the dialog and removes the link again', async () => {
    const { onChange, textbox } = renderEditor();
    await selectAll(textbox);

    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add link' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'URL' }), 'javascript:x');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));
    expect(await within(dialog).findByText('Use an http, https, or tg link')).toBeVisible();
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'URL' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'URL' }), 'example.org');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'Dark ambient',
                  marks: [{ type: 'link', attrs: { href: 'https://example.org' } }],
                },
              ],
            },
          ],
        }),
      );
    });

    await selectAll(textbox);
    await userEvent.keyboard('{Control>}k{/Control}');
    const edit = await screen.findByRole('dialog', { name: 'Edit link' });
    await userEvent.click(within(edit).getByRole('button', { name: 'Remove link' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith(body);
    });
  });

  it('places the cursor with a click after a selection', async () => {
    const { textbox } = renderEditor();
    await selectAll(textbox);

    // Later than ProseMirror's double-click window, so this is a single click.
    const later = Date.now() + 1000;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await userEvent.click(textbox);

    expect(document.getSelection()?.isCollapsed).toBe(true);
  });

  it('inserts a link at the cursor and cancels the dialog', async () => {
    const { onChange, textbox } = renderEditor({ type: 'doc', content: [{ type: 'paragraph' }] });
    await userEvent.click(textbox);

    await userEvent.keyboard('{Control>}k{/Control}');
    await userEvent.type(await screen.findByRole('textbox', { name: 'URL' }), 'https://x.org');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'https://x.org',
                marks: [{ type: 'link', attrs: { href: 'https://x.org' } }],
              },
            ],
          },
        ],
      });
    });

    await userEvent.click(screen.getByRole('button', { name: 'Link' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('wraps paragraphs in a quote', async () => {
    const { onChange, textbox } = renderEditor();
    await userEvent.click(textbox);

    await userEvent.click(screen.getByRole('button', { name: 'Quote' }));

    await waitFor(() => {
      // The trailing empty paragraph keeps a place to type after the quote; it renders as nothing.
      expect(onChange).toHaveBeenLastCalledWith({
        type: 'doc',
        content: [{ type: 'blockquote', content: body.content }, { type: 'paragraph' }],
      });
    });
  });

  it('applies Telegram keyboard shortcuts', async () => {
    const { onChange, textbox } = renderEditor();
    await selectAll(textbox);

    await userEvent.keyboard('{Control>}{Shift>}x{/Shift}{/Control}');
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}');

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Dark ambient',
                marks: [{ type: 'strike' }, { type: 'spoiler' }],
              },
            ],
          },
        ],
      });
    });
  });

  it('starts empty without a body', () => {
    const { textbox } = renderEditor(null);

    expect(textbox).toHaveTextContent('');
  });

  it('shows the toolbar end slot beside the toolbar', () => {
    render(
      <TooltipProvider>
        <ReviewBodyEditor initialBody={body} onChange={vi.fn()} toolbarEnd={<p>Format slot</p>} />
      </TooltipProvider>,
    );

    expect(screen.getByRole('toolbar', { name: 'Formatting' })).toBeVisible();
    expect(screen.getByText('Format slot')).toBeVisible();
  });
});
