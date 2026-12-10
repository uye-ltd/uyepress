import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it } from 'vitest';

import { App } from '@/app/app';
import type { AppDependencies } from '@/app/composition/dependencies';
import type { Dossier } from '@/entities/dossier';
import { createApiClient } from '@/shared/api';
import { APP_NAME } from '@/shared/config';
import { createNoopLogger } from '@/shared/lib/logger';
import { createTestQueryClient } from '@tests/support';
import { createFakeAlbumRepository } from '@tests/support/album';
import { createFakeChannelRepository } from '@tests/support/channel';
import { createFakeCoverRepository } from '@tests/support/cover';
import { createFakeDossierRepository, makeDossier } from '@tests/support/dossier';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

const first = makeReview({
  id: 'r1',
  tech: makeTech({ artist: 'Lustmord', title: 'Heresy' }),
  artist_query: 'Lustmord',
  album_query: 'Heresy',
});
const second = makeReview({ id: 'r2' });

/** A dossier young enough not to trigger the automatic lookup. */
function freshDossier(): Dossier {
  return { ...makeDossier(), generated_at: new Date().toISOString() };
}

function renderApp(path: string): void {
  const dependencies: AppDependencies = {
    logger: createNoopLogger(),
    queryClient: createTestQueryClient(),
    apiClient: createApiClient({ baseUrl: '' }),
    reviewRepository: createFakeReviewRepository([first, second]),
    dossierRepository: createFakeDossierRepository({ r1: freshDossier(), r2: freshDossier() }),
    coverRepository: createFakeCoverRepository({ r1: [], r2: [] }),
    channelRepository: createFakeChannelRepository(),
    albumRepository: createFakeAlbumRepository(),
    playbackAdapters: [],
  };
  render(
    <App dependencies={dependencies} history={createMemoryHistory({ initialEntries: [path] })} />,
  );
}

// Compiling a lazy page on first import can outlast the `findBy*` timeout.
beforeAll(async () => {
  await Promise.all([import('@/pages/review'), import('@/pages/settings')]);
});

describe('App', () => {
  it('renders the home page with the review sidebar', async () => {
    renderApp('/');

    expect(await screen.findByRole('heading', { name: APP_NAME })).toBeVisible();
    expect(document.title).toBe(APP_NAME);
    expect(screen.getByRole('link', { name: APP_NAME })).toHaveAttribute('data-status', 'active');
    const list = await screen.findByRole('list', { name: 'Review list' });
    expect(within(list).getAllByRole('link')).toHaveLength(2);
  });

  it('opens a review from the sidebar and switches between reviews', async () => {
    renderApp('/');

    await userEvent.click(await screen.findByRole('link', { name: /Lustmord/ }));

    expect(await screen.findByRole('heading', { name: 'Lustmord Heresy' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Review · ${APP_NAME}`);
    });
    expect(screen.getByRole('link', { name: /Lustmord/ })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('region', { name: 'Post preview' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Reference' }));
    expect(await screen.findByRole('tablist', { name: 'Dossier' })).toBeVisible();

    await userEvent.click(screen.getByRole('link', { name: /Daniel Crommie/ }));

    expect(await screen.findByRole('heading', { name: 'Daniel Crommie Animosity' })).toBeVisible();
  });

  it('creates a review and opens it', async () => {
    renderApp('/');

    const form = await screen.findByRole('form', { name: 'New review' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Artist' }), 'Thomas Köner');
    await userEvent.type(within(form).getByRole('textbox', { name: 'Album' }), 'Permafrost');
    await userEvent.click(within(form).getByRole('button', { name: 'Create review' }));

    expect(await screen.findByRole('heading', { name: 'Thomas Köner Permafrost' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Reference' }));
    expect(screen.getByRole('status', { name: 'Looking up the dossier' })).toBeVisible();
  });

  it('opens the settings from the header with the channel list', async () => {
    renderApp('/');

    await userEvent.click(await screen.findByRole('link', { name: 'Settings' }));

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Settings · ${APP_NAME}`);
    });
    expect(await screen.findByText(/No channels yet/)).toBeVisible();
    // The review sidebar stays next to the settings.
    expect(screen.getByRole('list', { name: 'Review list' })).toBeVisible();
  });

  it('shows that a review does not exist', async () => {
    renderApp('/reviews/missing');

    expect(await screen.findByText('Review not found', {}, { timeout: 5000 })).toBeVisible();
  });

  it('renders the not-found page for unknown URLs and links back home', async () => {
    renderApp('/missing/page');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Page not found · ${APP_NAME}`);
    });
    await userEvent.click(screen.getByRole('link', { name: 'Go home' }));

    expect(await screen.findByRole('heading', { name: APP_NAME })).toBeVisible();
  });
});
