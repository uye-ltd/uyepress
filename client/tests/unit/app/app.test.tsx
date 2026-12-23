import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { App } from '@/app/app';
import type { AppDependencies } from '@/app/composition/dependencies';
import type { Dossier } from '@/entities/dossier';
import type { ReviewRepository } from '@/entities/review';
import type { SessionRepository } from '@/entities/session';
import { ApiError, createApiClient } from '@/shared/api';
import { APP_NAME } from '@/shared/config';
import { createNoopLogger } from '@/shared/lib/logger';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';
import { createTestQueryClient } from '@tests/support';
import { createFakeAlbumRepository } from '@tests/support/album';
import { createFakeChannelRepository } from '@tests/support/channel';
import { createFakeCoverRepository } from '@tests/support/cover';
import { createFakeDossierRepository, makeDossier } from '@tests/support/dossier';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';
import { createFakeSessionRepository } from '@tests/support/session';

const first = makeReview({
  id: 'r1',
  tech: makeTech({ artist: 'Lustmord', title: 'Heresy' }),
  artist_query: 'Lustmord',
  album_query: 'Heresy',
});
const second = makeReview({ id: 'r2' });

const latest = makePublishedReview({ id: 'p1', slug: 'gb-herzsprung' });
const older = makePublishedReview({
  id: 'p2',
  slug: 'soar-soar',
  artist: 'Soar',
  title: 'Soar',
  tags: ['folk'],
  published_at: '2026-11-28T09:00:00Z',
  telegram_url: null,
});

/** A dossier young enough not to trigger the automatic lookup. */
function freshDossier(): Dossier {
  return { ...makeDossier(), generated_at: new Date().toISOString() };
}

function startApp(
  path: string,
  {
    admin = true,
    reviews,
    session = createFakeSessionRepository(admin),
  }: { admin?: boolean; reviews?: ReviewRepository; session?: SessionRepository } = {},
) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const dependencies: AppDependencies = {
    logger: createNoopLogger(),
    queryClient: createTestQueryClient(),
    apiClient: createApiClient({ baseUrl: '' }),
    reviewRepository: reviews ?? createFakeReviewRepository([first, second]),
    dossierRepository: createFakeDossierRepository({ r1: freshDossier(), r2: freshDossier() }),
    coverRepository: createFakeCoverRepository({ r1: [], r2: [] }),
    channelRepository: createFakeChannelRepository(),
    albumRepository: createFakeAlbumRepository(),
    sessionRepository: session,
    publishedReviewRepository: createFakePublishedReviewRepository([latest, older]),
    playbackAdapters: [],
  };
  render(<App dependencies={dependencies} history={history} />);
  return history;
}

// Compiling a lazy page on first import can outlast the `findBy*` timeout.
beforeAll(async () => {
  await Promise.all([
    import('@/pages/review'),
    import('@/pages/settings'),
    import('@/pages/about'),
    import('@/pages/login'),
  ]);
});

describe('App: public site', () => {
  it('shows the latest published review at home', async () => {
    startApp('/', { admin: false });

    expect(await screen.findByRole('heading', { level: 1, name: /GB.*Herzsprung/ })).toBeVisible();
    expect(document.title).toBe(APP_NAME);
    const list = await screen.findByRole('list', { name: 'Review list' });
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument();
  });

  it('filters by a hashtag of the review and keeps the filter in the address', async () => {
    const history = startApp('/reviews/soar-soar', { admin: false });

    const tags = await screen.findByRole('group', { name: 'Hashtags' });
    await userEvent.click(within(tags).getByRole('button', { name: '#folk' }));

    await waitFor(() => {
      expect(history.location.search).toContain('tags=folk');
    });
    const list = screen.getByRole('list', { name: 'Review list' });
    await waitFor(() => {
      expect(within(list).getAllByRole('link')).toHaveLength(1);
    });
    expect(screen.getByRole('group', { name: 'Active filters' })).toHaveTextContent('#folk');
  });

  it('opens a review from the list by its slug with the title', async () => {
    const history = startApp('/', { admin: false });

    await userEvent.click(await screen.findByRole('link', { name: /Soar.*Soar/s }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/reviews/soar-soar');
    });
    expect(await screen.findByRole('heading', { level: 1, name: /Soar/ })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Soar — Soar · ${APP_NAME}`);
    });
  });

  it('replaces an old ID link with the slug', async () => {
    const history = startApp('/reviews/p2', { admin: false });

    await waitFor(() => {
      expect(history.location.pathname).toBe('/reviews/soar-soar');
    });
  });

  it('offers Admin and Edit to the admin', async () => {
    const history = startApp('/reviews/gb-herzsprung');

    expect(await screen.findByRole('link', { name: 'Admin' })).toBeVisible();
    await userEvent.click(await screen.findByRole('link', { name: 'Edit' }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/admin/reviews/p1');
    });
  });

  it('works as for any visitor when the session cannot be read', async () => {
    const session = createFakeSessionRepository();
    vi.spyOn(session, 'me').mockRejectedValue(new ApiError(502, undefined, undefined));
    startApp('/', { session });

    expect(await screen.findByRole('heading', { level: 1, name: /GB.*Herzsprung/ })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the About page', async () => {
    startApp('/about', { admin: false });

    expect(await screen.findByRole('heading', { name: 'About' })).toBeVisible();
    expect(screen.getByText(/album reviews/)).toBeVisible();
  });

  it('renders the not-found page for unknown URLs and links back home', async () => {
    startApp('/missing/page', { admin: false });

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    await waitFor(() => {
      expect(document.title).toBe(`Page not found · ${APP_NAME}`);
    });
    await userEvent.click(screen.getByRole('link', { name: 'Go home' }));

    expect(await screen.findByRole('heading', { level: 1, name: /Herzsprung/ })).toBeVisible();
  });
});

describe('App: admin', () => {
  it('asks to sign in, then opens the page asked for', async () => {
    const history = startApp('/admin/settings', { admin: false });

    expect(await screen.findByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
    expect(history.location.search).toContain('next=%2Fadmin%2Fsettings');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password');

    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), MOCK_ADMIN_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(history.location.pathname).toBe('/admin/settings');
  });

  it('skips the sign-in page for a signed-in admin', async () => {
    const history = startApp('/admin/login?next=%2Fadmin%2Fsettings');

    await waitFor(() => {
      expect(history.location.pathname).toBe('/admin/settings');
    });
  });

  it('asks to sign in again when the session has ended', async () => {
    const session = createFakeSessionRepository(true);
    const reviews = createFakeReviewRepository([first]);
    vi.spyOn(reviews, 'list').mockImplementation(async () => {
      await session.signOut();
      throw new ApiError(401, undefined, undefined);
    });
    const history = startApp('/admin', { reviews, session });

    expect(await screen.findByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
    expect(history.location.search).toContain('next=%2Fadmin');
  });

  it.each(['role-required', 'second-factor-required'] as const)(
    'explains an account that lost its access with %s',
    async (denied) => {
      const session = createFakeSessionRepository(true, { keycloak: true });
      const reviews = createFakeReviewRepository([first]);
      const type = `urn:uyepress:problem:${denied}`;
      vi.spyOn(reviews, 'list').mockImplementation(() => {
        vi.spyOn(session, 'me').mockResolvedValue({ admin: false, denied, keycloak: true });
        throw new ApiError(403, { type, title: 'Forbidden', status: 403 }, undefined);
      });
      const history = startApp('/admin', { reviews, session });

      expect(await screen.findByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
      expect(history.location.pathname).toBe('/admin/login');
      expect(screen.getByRole('alert')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
      expect(screen.queryByRole('link', { name: /your account/ })).not.toBeInTheDocument();
    },
  );

  it('explains a failed sign-in that the gateway returned to the start page', async () => {
    const history = startApp('/?login_error=expired', {
      session: createFakeSessionRepository(false, { keycloak: true }),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('The sign-in took too long');
    expect(history.location.pathname).toBe('/admin/login');
    expect(screen.getByRole('link', { name: 'Sign in with your account' })).toBeVisible();
  });

  it('ignores an unknown reason for a failed sign-in', async () => {
    const history = startApp('/?login_error=other', { admin: false });

    expect(await screen.findByRole('heading', { level: 1, name: /GB.*Herzsprung/ })).toBeVisible();
    expect(history.location.pathname).toBe('/');
  });

  it('returns to the sign-in page where no gateway answers', async () => {
    const history = startApp('/auth/login?next=%2Fadmin%2Fsettings', {
      session: createFakeSessionRepository(false, { keycloak: true }),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in is unavailable');
    expect(history.location.pathname).toBe('/admin/login');
    expect(screen.getByRole('link', { name: 'Sign in with your account' })).toHaveAttribute(
      'href',
      '/auth/login?next=%2Fadmin%2Fsettings',
    );
    expect(screen.getByLabelText('Password')).toBeVisible();
  });

  it('renders the workspace with the review sidebar and signs out', async () => {
    const history = startApp('/admin');

    expect(await screen.findByRole('heading', { name: APP_NAME })).toBeVisible();
    const list = await screen.findByRole('list', { name: 'Review list' });
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'View site' })).toHaveAttribute('href', '/');

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/');
    });
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('opens a review from the sidebar and switches between reviews', async () => {
    startApp('/admin');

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

  it('links a published review to its public page', async () => {
    const published = makeReview({ id: 'r3', status: 'published', slug: 'gb-herzsprung' });
    startApp('/admin/reviews/r3', { reviews: createFakeReviewRepository([published]) });

    expect(await screen.findByRole('link', { name: 'Open public page' })).toHaveAttribute(
      'href',
      '/reviews/gb-herzsprung',
    );
  });

  it('creates a review and opens it', async () => {
    startApp('/admin');

    const form = await screen.findByRole('form', { name: 'New review' });
    await userEvent.type(within(form).getByRole('textbox', { name: 'Artist' }), 'Thomas Köner');
    await userEvent.type(within(form).getByRole('textbox', { name: 'Album' }), 'Permafrost');
    await userEvent.click(within(form).getByRole('button', { name: 'Create review' }));

    expect(await screen.findByRole('heading', { name: 'Thomas Köner Permafrost' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Reference' }));
    expect(screen.getByRole('status', { name: 'Looking up the dossier' })).toBeVisible();
  });

  it('opens the settings from the header with the channel list', async () => {
    startApp('/admin');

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
    startApp('/admin/reviews/missing');

    expect(await screen.findByText('Review not found', {}, { timeout: 5000 })).toBeVisible();
  });
});
