import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ReviewRepository } from '@/entities/review';
import { ReviewSidebar } from '@/widgets/review-sidebar';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

const reviews = [
  makeReview({ id: 'r1', cover_id: 'c1', tech: makeTech({ artist: 'Lustmord', title: 'Heresy' }) }),
  makeReview({ id: 'r2', status: 'published' }),
  makeReview({
    id: 'r3',
    lookup_status: 'running',
    tech: makeTech({ artist: 'Thomas Köner', title: 'Permafrost' }),
  }),
];

function renderSidebar(repository: ReviewRepository = createFakeReviewRepository(reviews)) {
  const props = { onSelect: vi.fn(), onCreated: vi.fn() };
  renderWithProviders(
    <ReviewSidebar activeReviewId="r2" getHref={(id) => `/reviews/${id}`} {...props} />,
    { reviewRepository: repository },
  );
  return props;
}

describe('ReviewSidebar', () => {
  it('lists reviews with cover, status, and lookup progress, highlighting the open one', async () => {
    const { onSelect } = renderSidebar();

    const list = await screen.findByRole('list', { name: 'Review list' });
    const links = within(list).getAllByRole('link');
    expect(links).toHaveLength(3);
    expect(links[1]).toHaveAttribute('aria-current', 'page');
    expect(links[1]).toHaveAttribute('href', '/reviews/r2');
    expect(within(links[2]!).getByRole('status')).toHaveTextContent('Looking up');
    expect(within(list).getAllByRole('presentation')[0]).toHaveAttribute(
      'src',
      '/api/v1/covers/c1/thumbnail',
    );

    await userEvent.click(links[0]!);
    expect(onSelect).toHaveBeenCalledWith('r1');
  });

  it('moves focus with the arrow keys', async () => {
    renderSidebar();
    const links = within(await screen.findByRole('list', { name: 'Review list' })).getAllByRole(
      'link',
    );

    links[0]!.focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(links[1]).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(links[2]).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(links[1]).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(links[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(links[2]).toHaveFocus();
  });

  it('searches and filters by status', async () => {
    renderSidebar();
    await screen.findByRole('list', { name: 'Review list' });

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search reviews' }), 'perma');
    await waitFor(() => {
      expect(screen.getAllByRole('link')).toHaveLength(1);
    });
    expect(screen.getByRole('link', { name: /Thomas Köner/ })).toBeVisible();

    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search reviews' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'scheduled');
    expect(await screen.findByText('No reviews match.')).toBeVisible();
  });

  it('shows an empty state and an error with retry', async () => {
    renderSidebar(createFakeReviewRepository());
    expect(await screen.findByText('No reviews yet.')).toBeVisible();
  });

  it('retries a failed load', async () => {
    const repository = createFakeReviewRepository(reviews);
    vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderSidebar(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load reviews');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('list', { name: 'Review list' })).toBeVisible();
  });
});
