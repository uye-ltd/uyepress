import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useCoverViewer } from '@/features/pick-cover/model/use-cover-viewer';
import { makeCover } from '@tests/support/cover';

const covers = [makeCover({ id: 'a' }), makeCover({ id: 'b' }), makeCover({ id: 'c' })];

describe('useCoverViewer', () => {
  it('starts on the given cover and pages cyclically in both directions', () => {
    const { result } = renderHook(() => useCoverViewer(covers, 'c'));
    expect(result.current).toMatchObject({ index: 2, count: 3 });
    expect(result.current.cover?.id).toBe('c');

    act(() => {
      result.current.page(1);
    });
    expect(result.current.cover?.id).toBe('a');
    act(() => {
      result.current.page(-1);
    });
    expect(result.current.cover?.id).toBe('c');
    act(() => {
      result.current.page(-1);
    });
    expect(result.current.cover?.id).toBe('b');
  });

  it('shows a cover by ID and falls back to the first one when the ID is unknown', () => {
    const { result } = renderHook(() => useCoverViewer(covers, 'missing'));
    expect(result.current.cover?.id).toBe('a');

    act(() => {
      result.current.show('b');
    });
    expect(result.current.index).toBe(1);
  });

  it('has nothing to show and nowhere to page without covers', () => {
    const { result } = renderHook(() => useCoverViewer([], null));

    act(() => {
      result.current.page(1);
    });

    expect(result.current).toMatchObject({ cover: null, count: 0, index: 0 });
  });
});
