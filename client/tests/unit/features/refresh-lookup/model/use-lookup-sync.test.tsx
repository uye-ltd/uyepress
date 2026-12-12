import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LookupStatus } from '@/entities/review';
import { useLookupSync } from '@/features/refresh-lookup';
import { createQueryWrapper, createTestQueryClient } from '@tests/support';

describe('useLookupSync', () => {
  it('refreshes the dossier, covers, and suggestions when a lookup finishes', () => {
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const { rerender } = renderHook(
      ({ id, status }: { id: string; status: LookupStatus }) => {
        useLookupSync(id, status);
      },
      { wrapper: createQueryWrapper(queryClient), initialProps: { id: 'r1', status: 'running' } },
    );

    rerender({ id: 'r2', status: 'done' });
    expect(invalidate).not.toHaveBeenCalled();

    rerender({ id: 'r2', status: 'pending' });
    rerender({ id: 'r2', status: 'done' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['dossiers', 'r2'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['covers', 'r2'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['reviews', 'tag-suggestions', 'r2'] });
  });
});
