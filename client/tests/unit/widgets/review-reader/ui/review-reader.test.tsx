import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PublishedReview } from '@/entities/published-review';
import { ReviewReader } from '@/widgets/review-reader';
import type { ReviewReaderProps } from '@/widgets/review-reader';
import { renderWithProviders } from '@tests/support';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';

const newest = makePublishedReview({
  id: 'p0',
  slug: 'okra-tape-night-bus-dub',
  artist: 'Okra Tape',
  title: 'Night Bus Dub',
  published_at: '2026-12-11T09:00:00Z',
});
const review = makePublishedReview();
const sameArtist = makePublishedReview({
  id: 'p2',
  slug: 'gb-kammerton',
  title: 'Kammerton',
  published_at: '2026-11-11T09:00:00Z',
});

function renderReader(
  props: Partial<ReviewReaderProps> = {},
  reviews: PublishedReview[] = [newest, review, sameArtist],
) {
  const handlers = { onToggleTag: vi.fn(), onSelect: vi.fn(), onResolved: vi.fn() };
  renderWithProviders(
    <ReviewReader
      slug="gb-herzsprung"
      filter={{ tags: ['rock'] }}
      getHref={(slug) => `/reviews/${slug}`}
      {...handlers}
      {...props}
    />,
    { publishedReviewRepository: createFakePublishedReviewRepository(reviews) },
  );
  return handlers;
}

const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
}

afterEach(() => {
  if (clipboard === undefined) {
    Reflect.deleteProperty(navigator, 'clipboard');
  } else {
    Object.defineProperty(navigator, 'clipboard', clipboard);
  }
});

describe('ReviewReader', () => {
  it('shows the record, the publication, and the text', async () => {
    renderReader({}, [review]);

    expect(
      await screen.findByRole('heading', { level: 1, name: /GB.*Herzsprung, 2026.*AD 93/s }),
    ).toBeVisible();
    expect(screen.queryByAltText('')).not.toBeInTheDocument();
    expect(screen.getByText('10 December 2026 · uyebar radio')).toBeVisible();
    expect(screen.getByText('cold', { selector: 'strong' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open in Telegram ↗' })).toHaveAttribute(
      'href',
      'https://t.me/uyebar/101',
    );
    expect(screen.getByRole('link', { name: 'bandcamp' })).toHaveAttribute('target', '_blank');
  });

  it('renders part covers together and keeps their catalog order', async () => {
    const bundle = makePublishedReview({
      status: 'archive',
      parts: [
        {
          part_index: 1,
          artist: 'Artist',
          title: 'First',
          year: null,
          label: null,
          cover: review.cover,
        },
        { part_index: 2, artist: 'Artist', title: 'Second', year: null, label: null, cover: null },
      ],
    });
    renderReader({}, [bundle]);

    const covers = await screen.findByRole('list', { name: 'Release covers' });
    expect(
      within(covers)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['First', 'Second']);
    expect(within(covers).getByRole('img', { name: 'Cover of First' })).toBeVisible();
    expect(within(covers).getByRole('img', { name: 'No cover for Second' })).toBeVisible();
  });

  it('toggles the list filter with a hashtag', async () => {
    const { onToggleTag } = renderReader();

    const tags = await screen.findByRole('group', { name: 'Hashtags' });
    expect(within(tags).getByRole('button', { name: '#rock' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(within(tags).getByRole('button', { name: '#electronic' }));

    expect(onToggleTag).toHaveBeenCalledWith('electronic');
  });

  it('copies the link of the page', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    renderReader();

    await userEvent.click(await screen.findByRole('button', { name: 'Copy link' }));

    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/reviews/gb-herzsprung`);
    expect(await screen.findByText('Link copied')).toBeVisible();
  });

  it('shows the address when copying fails', async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    renderReader();

    await userEvent.click(await screen.findByRole('button', { name: 'Copy link' }));

    expect((await screen.findAllByText('Could not copy the link'))[0]).toBeVisible();
  });

  it('lists more of the same artist and the neighbours in the list', async () => {
    const { onSelect } = renderReader({ filter: {} });

    const more = await screen.findByRole('region', { name: 'More like this' });
    expect(within(more).getByRole('region', { name: 'Same artist' })).toHaveTextContent(
      'Kammerton',
    );
    const pager = await screen.findByRole('navigation', { name: 'Previous and next reviews' });
    expect(
      within(pager).getByRole('link', { name: /← Okra Tape — Night Bus Dub/ }),
    ).toHaveAttribute('href', '/reviews/okra-tape-night-bus-dub');
    await userEvent.click(within(pager).getByRole('link', { name: /GB — Kammerton →/ }));

    expect(onSelect).toHaveBeenCalledWith('gb-kammerton');
  });

  it('shows extra actions, such as Edit', async () => {
    renderReader({ actions: (loaded) => <a href={`/admin/reviews/${loaded.id}`}>Edit</a> });

    expect(await screen.findByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/admin/reviews/00000000-0000-4000-8000-0000000000a1',
    );
  });

  it('reports the slug of an old ID link', async () => {
    const { onResolved } = renderReader({ slug: review.id });

    await waitFor(() => {
      expect(onResolved).toHaveBeenCalledWith('gb-herzsprung');
    });
  });

  it('says when a review is not published, and shows other failures', async () => {
    renderReader({ slug: 'nothing' });
    expect(
      await screen.findByText('This review does not exist or is not published.'),
    ).toBeVisible();
  });

  it('shows an empty text and a failure with a retry', async () => {
    const reviews = createFakePublishedReviewRepository([
      makePublishedReview({ body: { text: '', entities: [] }, telegram_url: null, links: [] }),
    ]);
    vi.spyOn(reviews, 'get').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(
      <ReviewReader
        slug="gb-herzsprung"
        filter={{}}
        onToggleTag={vi.fn()}
        getHref={(slug) => slug}
        onSelect={vi.fn()}
      />,
      { publishedReviewRepository: reviews },
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('The review has no text.')).toBeVisible();
    expect(screen.queryByRole('link', { name: /Telegram/ })).not.toBeInTheDocument();
  });
});

describe('ReviewReader archive', () => {
  it('shows the playlist link without an empty review message', async () => {
    const url = 'https://vk.com/music/playlist/-109302706_1';
    renderReader({}, [
      makePublishedReview({
        status: 'archive',
        vk_url: url,
        telegram_url: null,
        posts: [],
        body: { text: '', entities: [] },
      }),
    ]);
    expect(await screen.findByRole('link', { name: 'Open in VK ↗' })).toHaveAttribute('href', url);
    expect(screen.queryByText('The review has no text.')).not.toBeInTheDocument();
  });

  it('shows the archive status, source date, VK link, and every text', async () => {
    const archived = makePublishedReview({
      status: 'archive',
      published_at: '2017-01-01T21:00:00Z',
      channel_title: null,
      telegram_url: null,
      vk_url: 'https://vk.com/wall-109302706_1',
      body: { text: 'First archive text', entities: [] },
      posts: [
        {
          vk_id: '-109302706_1',
          url: 'https://vk.com/wall-109302706_1',
          published_at: '2016-11-25T21:00:00Z',
          signature: 'Игорь',
          body: { text: 'First archive text', entities: [] },
        },
        {
          vk_id: '-109302706_2',
          url: 'https://vk.com/wall-109302706_2',
          published_at: '2017-01-01T21:00:00Z',
          signature: null,
          body: { text: 'Second archive text', entities: [] },
        },
      ],
    });
    renderReader({}, [archived]);

    expect(await screen.findByText('Archive')).toBeVisible();
    expect(screen.getAllByText('2 January 2017')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: 'Open in VK ↗' })[0]).toHaveAttribute(
      'href',
      'https://vk.com/wall-109302706_1',
    );
    expect(screen.getByText('First archive text')).toBeVisible();
    expect(screen.getByText('Second archive text')).toBeVisible();
    expect(screen.getByText(/26 November 2016/)).toBeVisible();
    expect(screen.getByText(/· Игорь/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open in Telegram ↗' })).toBeNull();
  });
});
