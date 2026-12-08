import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ReviewNotFoundError } from '@/entities/review';
import { DeleteReviewButton } from '@/features/delete-review';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const review = makeReview({ id: 'r1' });

async function confirm(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Delete review' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));
}

describe('DeleteReviewButton', () => {
  it('deletes after confirmation', async () => {
    const repository = createFakeReviewRepository([review]);
    const onDeleted = vi.fn();
    renderWithProviders(<DeleteReviewButton review={review} onDeleted={onDeleted} />, {
      reviewRepository: repository,
    });

    expect(screen.getByRole('button', { name: 'Delete review' })).toHaveAccessibleDescription(
      'Daniel Crommie — Animosity',
    );
    await confirm();

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
    await expect(repository.list()).resolves.toEqual([]);
  });

  it('treats a review that is already gone as deleted', async () => {
    const repository = createFakeReviewRepository([review]);
    vi.spyOn(repository, 'remove').mockRejectedValueOnce(new ReviewNotFoundError('r1'));
    const onDeleted = vi.fn();
    renderWithProviders(<DeleteReviewButton review={review} onDeleted={onDeleted} />, {
      reviewRepository: repository,
    });

    await confirm();

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it('reports a failure', async () => {
    const repository = createFakeReviewRepository([review]);
    vi.spyOn(repository, 'remove').mockRejectedValueOnce(new Error('offline'));
    const onDeleted = vi.fn();
    renderWithProviders(<DeleteReviewButton review={review} onDeleted={onDeleted} />, {
      reviewRepository: repository,
    });

    await confirm();

    expect((await screen.findAllByText('Could not delete the review'))[0]).toBeVisible();
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
