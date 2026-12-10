import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { PublishError, reviewKeys, ReviewRepositoryProvider } from '@/entities/review';
import { usePublishActions } from '@/features/publish-review/model/use-publish-actions';
import { createQueryWrapper, createTestQueryClient } from '@tests/support';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

describe('usePublishActions', () => {
  it('refreshes the review and the lists after a rejected action', async () => {
    const review = makeReview();
    const repository = createFakeReviewRepository([review]);
    vi.spyOn(repository, 'publish').mockRejectedValue(
      new PublishError('conflict', 'Already published'),
    );
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const QueryWrapper = createQueryWrapper(queryClient);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryWrapper>
        <ReviewRepositoryProvider value={repository}>{children}</ReviewRepositoryProvider>
      </QueryWrapper>
    );
    const { result } = renderHook(() => usePublishActions(review.id), { wrapper });

    await act(async () => {
      await result.current.publish
        .mutateAsync({ channelId: 'c', silent: false })
        .catch(() => undefined);
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: reviewKeys.detail(review.id) });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: reviewKeys.lists() });
  });
});
