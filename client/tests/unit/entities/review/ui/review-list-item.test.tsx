import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ReviewListItem } from '@/entities/review';
import type { ReviewSummary } from '@/entities/review';

const review: ReviewSummary = {
  id: 'r1',
  artist: 'Lustmord',
  album: 'Heresy',
  status: 'published',
  lookup_status: 'done',
  cover_id: null,
  updated_at: '2026-01-01T00:00:00Z',
  year: 1990,
  label: 'Cold Meat',
};

describe('ReviewListItem', () => {
  it('shows the review and selects it on a plain click', async () => {
    const onSelect = vi.fn();
    render(
      <ReviewListItem
        review={review}
        href="/reviews/r1"
        active
        thumbnail={null}
        onSelect={onSelect}
      />,
    );

    const link = screen.getByRole('link', {
      name: /Published.*Lustmord.*Heresy, 1990.*\(Cold Meat\)/s,
    });
    expect(link).toHaveAttribute('aria-current', 'page');
    await userEvent.click(link);

    expect(onSelect).toHaveBeenCalledWith('r1');
  });

  it('leaves modified clicks to the browser', () => {
    const onSelect = vi.fn();
    render(
      <ReviewListItem
        review={review}
        href="#r1"
        active={false}
        thumbnail={null}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByRole('link'), { metaKey: true });

    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows lookup progress and failures', () => {
    const { rerender } = render(
      <ReviewListItem
        review={{ ...review, lookup_status: 'running' }}
        href="#"
        active={false}
        thumbnail={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Looking up');

    rerender(
      <ReviewListItem
        review={{ ...review, lookup_status: 'failed', status: 'missed' }}
        href="#"
        active={false}
        thumbnail={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole('img', { name: 'Lookup failed' })).toBeVisible();
    expect(screen.getByText('Missed')).toBeVisible();
  });
});
