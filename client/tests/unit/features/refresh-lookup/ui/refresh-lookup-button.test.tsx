import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LookupInProgressError } from '@/entities/review';
import { RefreshLookupButton } from '@/features/refresh-lookup';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

describe('RefreshLookupButton', () => {
  it('queues the lookup again', async () => {
    const review = makeReview({ id: 'r1', lookup_status: 'failed', lookup_error: 'timeout' });
    const repository = createFakeReviewRepository([review]);
    const lookup = vi.spyOn(repository, 'lookup');
    renderWithProviders(<RefreshLookupButton review={review} />, { reviewRepository: repository });
    expect(screen.getByRole('alert')).toHaveTextContent('Lookup failed: timeout');

    await userEvent.click(screen.getByRole('button', { name: 'Refresh lookup' }));

    expect(lookup).toHaveBeenCalledWith('r1');
  });

  it('is disabled while a lookup runs', () => {
    renderWithProviders(<RefreshLookupButton review={makeReview({ lookup_status: 'running' })} />);

    expect(screen.getByRole('button', { name: /Looking up/ })).toBeDisabled();
  });

  it('ignores a lookup that is already queued and reports other failures', async () => {
    const review = makeReview({ id: 'r1' });
    const repository = createFakeReviewRepository([review]);
    vi.spyOn(repository, 'lookup')
      .mockRejectedValueOnce(new LookupInProgressError())
      .mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<RefreshLookupButton review={review} />, { reviewRepository: repository });

    await userEvent.click(screen.getByRole('button', { name: 'Refresh lookup' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Refresh lookup' })).toBeEnabled();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Refresh lookup' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
  });
});
