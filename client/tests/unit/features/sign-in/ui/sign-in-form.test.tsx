import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { sessionKeys } from '@/entities/session';
import { SignInForm } from '@/features/sign-in';
import { MOCK_ADMIN_PASSWORD } from '@/shared/mocks';
import { renderWithProviders } from '@tests/support';
import { createFakeSessionRepository } from '@tests/support/session';

describe('SignInForm', () => {
  it('refuses a wrong password and signs in with the right one', async () => {
    const onSignedIn = vi.fn();
    const { queryClient } = renderWithProviders(<SignInForm onSignedIn={onSignedIn} />);

    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong password');
    expect(onSignedIn).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText('Password'));
    await userEvent.type(screen.getByLabelText('Password'), MOCK_ADMIN_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await vi.waitFor(() => {
      expect(onSignedIn).toHaveBeenCalledOnce();
    });
    expect(queryClient.getQueryData(sessionKeys.me())).toMatchObject({ admin: true });
  });

  it('shows other failures as they are', async () => {
    const sessionRepository = createFakeSessionRepository();
    vi.spyOn(sessionRepository, 'signIn').mockRejectedValue(new Error('offline'));
    renderWithProviders(<SignInForm onSignedIn={vi.fn()} />, { sessionRepository });

    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toBeVisible();
  });
});
