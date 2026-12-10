import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { reviewKeys, useStatusSync } from '@/entities/review';
import type { ReviewStatus } from '@/entities/review';
import { createQueryWrapper, createTestQueryClient } from '@tests/support';

function setup(initial: ReviewStatus) {
  const queryClient = createTestQueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const view = renderHook(
    ({ status }) => {
      useStatusSync('r1', status);
    },
    {
      wrapper: createQueryWrapper(queryClient),
      initialProps: { status: initial },
    },
  );
  return { invalidate, ...view };
}

describe('useStatusSync', () => {
  it('refreshes the lists when a scheduled review is published or missed', () => {
    const { invalidate, rerender } = setup('scheduled');
    expect(invalidate).not.toHaveBeenCalled();
    rerender({ status: 'published' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: reviewKeys.lists() });
    rerender({ status: 'scheduled' });
    rerender({ status: 'missed' });
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('leaves the lists alone for other changes', () => {
    const { invalidate, rerender } = setup('draft');
    rerender({ status: 'scheduled' });
    rerender({ status: 'draft' });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
