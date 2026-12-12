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
