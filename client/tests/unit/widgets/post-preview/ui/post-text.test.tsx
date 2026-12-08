import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { PostText } from '@/widgets/post-preview/ui/post-text';

describe('PostText', () => {
  it('renders every entity type as formatting', () => {
    const text = 'b i u s c l q';
    render(
      <PostText
        text={text}
        entities={[
          { type: 'bold', offset: 0, length: 1 },
          { type: 'italic', offset: 2, length: 1 },
          { type: 'underline', offset: 4, length: 1 },
          { type: 'strikethrough', offset: 6, length: 1 },
          { type: 'code', offset: 8, length: 1 },
          { type: 'text_link', offset: 10, length: 1, url: 'https://x.test/' },
          { type: 'blockquote', offset: 12, length: 1 },
        ]}
      />,
    );

    expect(screen.getByText('b', { selector: 'strong' })).toBeVisible();
    expect(screen.getByText('i', { selector: 'em' })).toBeVisible();
    expect(screen.getByText('u', { selector: 'u' })).toBeVisible();
    expect(screen.getByText('s', { selector: 's' })).toBeVisible();
    expect(screen.getByText('c', { selector: 'code' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'l' })).toHaveAttribute('href', 'https://x.test/');
    expect(screen.getByText('q', { selector: 'blockquote' })).toBeVisible();
  });

  it('hides a spoiler until it is clicked or activated by keyboard', async () => {
    render(
      <PostText
        text="It ends badly. Twice."
        entities={[
          { type: 'spoiler', offset: 3, length: 11 },
          { type: 'spoiler', offset: 15, length: 6 },
        ]}
      />,
    );
    const [first, second] = screen.getAllByRole('button', { name: 'Spoiler, select to reveal' });

    await userEvent.click(first!);
    expect(screen.getByText('ends badly.')).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(1);

    second!.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
