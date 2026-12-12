import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useZoom } from '@/features/pick-cover/model/use-zoom';

describe('useZoom', () => {
  it('steps by 0.1 without float drift and stays within 1.0x to 4.0x', () => {
    const { result } = renderHook(() => useZoom());
    expect(result.current).toMatchObject({ factor: 1, label: '1.0x', canZoomOut: false });

    for (let step = 0; step < 3; step += 1) {
      act(() => {
        result.current.zoomIn();
      });
    }
    expect(result.current.factor).toBe(1.3);
    expect(result.current.label).toBe('1.3x');

    for (let step = 0; step < 40; step += 1) {
      act(() => {
        result.current.zoomIn();
      });
    }
    expect(result.current).toMatchObject({ factor: 4, label: '4.0x', canZoomIn: false });

    for (let step = 0; step < 50; step += 1) {
      act(() => {
        result.current.zoomOut();
      });
    }
    expect(result.current).toMatchObject({ factor: 1, zoomed: false });
  });

  it('toggles between 1x and 2x and resets', () => {
    const { result } = renderHook(() => useZoom());

    act(() => {
      result.current.toggle();
    });
    expect(result.current.factor).toBe(2);
    act(() => {
      result.current.zoomIn();
    });
    act(() => {
      result.current.toggle();
    });
    expect(result.current.factor).toBe(1);
    act(() => {
      result.current.toggle();
    });
    act(() => {
      result.current.reset();
    });
    expect(result.current.zoomed).toBe(false);
  });
});
