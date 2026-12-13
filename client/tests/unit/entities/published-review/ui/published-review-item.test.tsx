import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { PublishedReviewItem } from '@/entities/published-review';
import { makePublishedReview, toCard } from '@tests/support/published-review';

describe('PublishedReviewItem', () => {
  it('shows the record under the publication date and opens it', async () => {
    const onSelect = vi.fn();
    render(
      <PublishedReviewItem
        review={toCard(makePublishedReview({ cover: null }))}
        active={false}
        href="/reviews/gb-herzsprung"
        onSelect={onSelect}
      />,
    );

    const link = screen.getByRole('link', { name: /10 Dec 2026.*GB.*Herzsprung, 2026.*AD 93/s });
    expect(link).toHaveAttribute('href', '/reviews/gb-herzsprung');
    await userEvent.click(link);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});

it('marks an archive card with its source date', () => {
  render(
    <PublishedReviewItem
      review={toCard(
        makePublishedReview({
          status: 'archive',
          published_at: '2016-11-25T21:00:00Z',
          channel_title: null,
          telegram_url: null,
          vk_url: 'https://vk.com/wall-109302706_1',
        }),
      )}
      active={false}
      href="/reviews/gb-herzsprung"
      onSelect={vi.fn()}
    />,
  );

  expect(
    screen.getByRole('link', { name: /Archive · 26 Nov 2016.*GB.*Herzsprung/s }),
  ).toBeVisible();
});

it('marks an undated archive card', () => {
  render(
    <PublishedReviewItem
      review={toCard(makePublishedReview({ status: 'archive', published_at: null }))}
      active={false}
      href="/reviews/gb-herzsprung"
      onSelect={vi.fn()}
    />,
  );

  expect(screen.getByRole('link', { name: /Archive · Undated/ })).toBeVisible();
});
