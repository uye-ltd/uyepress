import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Session } from '@/entities/session';
import { useDraftStore } from '@/features/autosave-review/model/draft-store';
import { LoginPage } from '@/pages/login';
import { ApiError } from '@/shared/api';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';
import { makeReview, makeTech } from '@tests/support/review';
import { renderWithRouter } from '@tests/support/router';
import { createFakeSessionRepository } from '@tests/support/session';

const ACCOUNT = 'Sign in with your account';

function open(search: string, session: Partial<Session> = {}) {
  return renderWithRouter(LoginPage, {
    paths: ['/admin/login'],
    initial: `/admin/login${search}`,
    sessionRepository: createFakeSessionRepository(false, session),
  });
}

describe('LoginPage', () => {
  it('signs in with the password and opens the admin page that asked for it', async () => {
    const { history } = open('?next=%2Fadmin%2Fsettings');

    expect(await screen.findByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter the password')).toBeVisible();

    await userEvent.type(screen.getByLabelText('Password'), MOCK_ADMIN_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/admin/settings');
    });
  });

  it('offers only the password when the server has Keycloak off', async () => {
    open('');

    expect(await screen.findByLabelText('Password')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: ACCOUNT })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['?next=%2Fadmin%2Freviews%2Fr1%3Fa%3D1', '/auth/login?next=%2Fadmin%2Freviews%2Fr1%3Fa%3D1'],
    ['?next=https%3A%2F%2Fexample.com', '/auth/login?next=%2Fadmin'],
    ['', '/auth/login?next=%2Fadmin'],
  ])('leads to the gateway from %s', async (search, href) => {
    open(search, { keycloak: true });

    expect(await screen.findByRole('link', { name: ACCOUNT })).toHaveAttribute('href', href);
    expect(screen.getByLabelText('Password')).toBeVisible();
  });

  it('keeps unsaved edits before it leaves the page', async () => {
    open('', { keycloak: true });
    const link = await screen.findByRole('link', { name: ACCOUNT });
    const store = useDraftStore.getState();
    store.hydrate(makeReview({ id: 'r1' }));
    store.edit('r1', { tech: makeTech({ artist: 'Lustmord' }) });
    link.addEventListener('click', (event) => {
      event.preventDefault();
    });

    await userEvent.click(link);

    expect(sessionStorage.getItem('uyepress-unsaved-drafts')).toContain('Lustmord');
  });

  it.each([
    ['denied', 'Sign-in cancelled'],
    ['expired', 'The sign-in took too long'],
    ['failed', 'Sign-in did not work'],
    ['unavailable', 'Sign-in is unavailable'],
  ])('explains %s and waits for the admin', async (reason, title) => {
    const { history } = open(`?login_error=${reason}`, { keycloak: true });

    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    expect(screen.getByRole('link', { name: ACCOUNT })).toBeVisible();
    expect(history.location.pathname).toBe('/admin/login');
  });

  it('says that signing in is unavailable when the session cannot be read', async () => {
    const sessionRepository = createFakeSessionRepository();
    vi.spyOn(sessionRepository, 'me').mockRejectedValue(new ApiError(502, undefined, undefined));
    renderWithRouter(LoginPage, {
      paths: ['/admin/login'],
      initial: '/admin/login',
      sessionRepository,
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in is unavailable');
    expect(screen.getByRole('link', { name: ACCOUNT })).toBeVisible();
  });

  it.each([
    ['role-required', 'This account is not the admin'],
    ['second-factor-required', 'A second factor is missing'],
  ] as const)('explains %s and offers another account', async (denied, title) => {
    open('', { denied, keycloak: true });

    expect(await screen.findByRole('alert')).toHaveTextContent(title);
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('link', { name: ACCOUNT })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
