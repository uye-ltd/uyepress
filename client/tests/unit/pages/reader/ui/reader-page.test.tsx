import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { ReaderPage } from '@/pages/reader';
import { createFakePlaybackAdapter } from '@tests/support/playback';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';
import { renderWithRouter } from '@tests/support/router';

const latest = makePublishedReview();
const older = makePublishedReview({
  id: 'p2',
  slug: 'soar-soar',
  artist: 'Soar',
  title: 'Soar',
  year: 2019,
  tags: ['folk'],
  published_at: '2026-11-28T09:00:00Z',
});

function renderReader(initial: string, reviews = [latest, older]) {
  return renderWithRouter(ReaderPage, {
    paths: ['/', '/reviews/$slug'],
    initial,
    publishedReviewRepository: createFakePublishedReviewRepository(reviews),
  });
}

describe('ReaderPage', () => {
  it('shows the latest review at home and opens another from the list', async () => {
    const { history } = renderReader('/');

    expect(await screen.findByRole('heading', { level: 1, name: /Herzsprung/ })).toBeVisible();
    await userEvent.click(screen.getByRole('link', { name: /Soar.*Soar, 2019/s }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/reviews/soar-soar');
    });
    expect(await screen.findByRole('heading', { level: 1, name: /Soar/ })).toBeVisible();
  });

  it('stops the old album without releasing Spotify when opening another review', async () => {
    const a = 'https://open.spotify.com/album/aaaaaaaaaaaaaaaaaaaaaa';
    const b = 'https://open.spotify.com/album/bbbbbbbbbbbbbbbbbbbbbb';
    const spotify = createFakePlaybackAdapter('spotify');
    renderWithRouter(ReaderPage, {
      paths: ['/', '/reviews/$slug'],
      initial: '/',
      publishedReviewRepository: createFakePublishedReviewRepository([
        { ...latest, albums: [{ service: 'spotify', url: a }] },
        { ...older, albums: [{ service: 'spotify', url: b }] },
      ]),
      playbackAdapters: [spotify.adapter],
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(spotify.last().request.album.url).toBe(a);
    });
    const first = spotify.last();

    await userEvent.click(screen.getByRole('link', { name: /Soar.*Soar, 2019/s }));
    await screen.findByRole('heading', { level: 1, name: /Soar/ });
    await userEvent.click(await screen.findByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(spotify.last().request.album.url).toBe(b);
    });

    expect(first.session.stop).toHaveBeenCalledOnce();
    expect(spotify.release).not.toHaveBeenCalled();
  });

  it('filters the list from the sidebar into the address', async () => {
    const { history } = renderReader('/reviews/gb-herzsprung');

    const decades = await screen.findByRole('group', { name: 'Decades' });
    await userEvent.click(within(decades).getByRole('button', { name: '2010s' }));

    await waitFor(() => {
      expect(history.location.search).toContain('decade=2010');
    });
  });

  it('says when nothing is published', async () => {
    renderReader('/', []);

    expect(await screen.findByText('No reviews are published yet.')).toBeVisible();
  });
});
