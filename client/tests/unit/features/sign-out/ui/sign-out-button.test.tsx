import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { sessionKeys } from '@/entities/session';
import { SignOutButton } from '@/features/sign-out';
import { renderWithProviders } from '@tests/support';
import { createFakeSessionRepository } from '@tests/support/session';

describe('SignOutButton', () => {
  it('ends the session and reports it', async () => {
    const onSignedOut = vi.fn();
    const { queryClient } = renderWithProviders(<SignOutButton onSignedOut={onSignedOut} />, {
      sessionRepository: createFakeSessionRepository(true),
    });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(onSignedOut).toHaveBeenCalledOnce();
    });
    expect(queryClient.getQueryData(sessionKeys.me())).toMatchObject({ admin: false });
  });

  it('shows a failure as a toast', async () => {
    const sessionRepository = createFakeSessionRepository(true);
    vi.spyOn(sessionRepository, 'signOut').mockRejectedValue(new Error('offline'));
    renderWithProviders(<SignOutButton onSignedOut={vi.fn()} />, { sessionRepository });

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect((await screen.findAllByText('Could not sign out'))[0]).toBeVisible();
  });
});
