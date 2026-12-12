import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { LoginPage } from '@/pages/login';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';
import { renderWithRouter } from '@tests/support/router';

describe('LoginPage', () => {
  it('signs in and opens the admin page that asked for it', async () => {
    const { history } = renderWithRouter(LoginPage, {
      paths: ['/admin/login'],
      initial: '/admin/login?next=%2Fadmin%2Fsettings',
    });

    expect(await screen.findByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter the password')).toBeVisible();

    await userEvent.type(screen.getByLabelText('Password'), MOCK_ADMIN_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/admin/settings');
    });
  });
});
