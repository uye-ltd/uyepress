import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { PublishedReview, ReviewFilter } from '@/entities/published-review';
import { ReaderSidebar } from '@/widgets/reader-sidebar';
import { renderWithProviders } from '@tests/support';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';

const TAGS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9'];
const reviews: PublishedReview[] = [
  makePublishedReview({ tags: ['rock', ...TAGS] }),
  makePublishedReview({
    id: 'p2',
    slug: 'soar-soar',
    artist: 'Soar',
    title: 'Soar',
    year: 1994,
    tags: ['folk', 'rock'],
    published_at: '2026-11-28T09:00:00Z',
  }),
];

function Harness({
  initial = {},
  onChange,
}: {
  readonly initial?: ReviewFilter;
  readonly onChange?: (filter: ReviewFilter) => void;
}): ReactNode {
  const [filter, setFilter] = useState(initial);
  return (
    <ReaderSidebar
      filter={filter}
      onFilterChange={(next) => {
        onChange?.(next);
        setFilter(next);
      }}
      activeSlug="gb-herzsprung"
      getHref={(slug) => `/reviews/${slug}`}
      onSelect={vi.fn()}
    />
  );
}

function renderSidebar(props: Parameters<typeof Harness>[0] = {}, items = reviews) {
  const publishedReviewRepository = createFakePublishedReviewRepository(items);
  return renderWithProviders(<Harness {...props} />, { publishedReviewRepository });
}

describe('ReaderSidebar', () => {
  it('shows the count and the reviews under their dates', async () => {
    renderSidebar();

    const list = await screen.findByRole('list', { name: 'Review list' });
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    expect(screen.getByLabelText('2 reviews')).toBeVisible();
    expect(within(list).getAllByRole('link')[0]).toHaveAttribute('aria-current', 'page');
    expect(within(list).getAllByRole('link')[1]).toHaveTextContent('28 Nov 2026');
  });

  it('filters by the top tags, with the rest behind Show all', async () => {
    renderSidebar();

    const tags = await screen.findByRole('group', { name: 'Tags' });
    expect(within(tags).getAllByRole('button')).toHaveLength(8);
    await userEvent.click(screen.getByRole('button', { name: 'Show all tags (11)' }));
    expect(within(tags).getAllByRole('button')).toHaveLength(11);

    await userEvent.click(within(tags).getByRole('button', { name: /#folk/ }));

    await waitFor(() => {
      expect(screen.getAllByRole('link', { name: /Soar/ })).toHaveLength(1);
    });
    expect(screen.queryByRole('link', { name: /Herzsprung/ })).not.toBeInTheDocument();
    const active = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(within(active).getByRole('button', { name: 'Remove #folk' }));
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
  });

  it('opens the years of a decade and clears every filter', async () => {
    const onChange = vi.fn();
    renderSidebar({ onChange });

    const decades = await screen.findByRole('group', { name: 'Decades' });
    await userEvent.click(within(decades).getByRole('button', { name: '1990s' }));
    expect(onChange).toHaveBeenLastCalledWith({ decade: 1990, year: undefined });
    const years = await screen.findByRole('group', { name: 'Years' });
    await userEvent.click(within(years).getByRole('button', { name: '1994' }));
    expect(onChange).toHaveBeenLastCalledWith({ decade: 1990, year: 1994 });

    const active = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(within(active).getByRole('button', { name: 'Remove 1994' }));
    expect(onChange).toHaveBeenLastCalledWith({ decade: 1990, year: undefined });
    await userEvent.click(
      within(screen.getByRole('group', { name: 'Active filters' })).getByRole('button', {
        name: 'Remove 1990s',
      }),
    );
    expect(onChange).toHaveBeenLastCalledWith({ decade: undefined, year: undefined });
  });

  it('searches once typing pauses, orders the list, and clears', async () => {
    const onChange = vi.fn();
    renderSidebar({ onChange });

    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search reviews' }), 'soar');
    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({ q: 'soar' });
    });
    await userEvent.click(screen.getByRole('button', { name: 'A–Z' }));
    expect(onChange).toHaveBeenLastCalledWith({ q: 'soar', sort: 'az' });

    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenLastCalledWith({ sort: 'az' });
    expect(screen.getByRole('searchbox', { name: 'Search reviews' })).toHaveValue('');
  });

  it('toggles the filters and counts the chosen ones', async () => {
    renderSidebar({ initial: { tags: ['rock'], year: 1994 } });

    const toggle = await screen.findByRole('button', { name: 'Filters (2)' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('says when no review matches or none is published', async () => {
    const { unmount } = renderSidebar({ initial: { q: 'nothing' } });
    expect(await screen.findByText('No reviews match these filters.')).toBeVisible();
    unmount();

    renderSidebar({}, []);
    expect(await screen.findByText('No reviews yet.')).toBeVisible();
  });

  it('shows a failure with a retry', async () => {
    const publishedReviewRepository = createFakePublishedReviewRepository(reviews);
    vi.spyOn(publishedReviewRepository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<Harness />, { publishedReviewRepository });

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('list', { name: 'Review list' })).toBeVisible();
  });

  it('loads the next page on request', async () => {
    const publishedReviewRepository = createFakePublishedReviewRepository(reviews);
    const list = publishedReviewRepository.list.bind(publishedReviewRepository);
    vi.spyOn(publishedReviewRepository, 'list').mockImplementation(async (filter, cursor) => {
      const page = await list(filter);
      return cursor === null || cursor === undefined
        ? { ...page, items: page.items.slice(0, 1), next_cursor: '1' }
        : { ...page, items: page.items.slice(1) };
    });
    renderWithProviders(<Harness />, { publishedReviewRepository });

    await userEvent.click(await screen.findByRole('button', { name: 'Show more' }));

    expect(await screen.findByRole('link', { name: /Soar/ })).toBeVisible();
  });
});
