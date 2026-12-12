import { useRef } from 'react';
import type { PointerEvent } from 'react';

/** Pixels the pointer must travel before a press counts as a drag instead of a click. */
const DRAG_THRESHOLD = 4;

/** Drag-to-pan for a scrollable element; `wasDragged` tells a click handler to ignore the click that ends a drag. */
export function useDragPan() {
  const start = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const dragged = useRef(false);
  return {
    wasDragged: (): boolean => {
      const result = dragged.current;
      dragged.current = false;
      return result;
    },
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'touch' || event.button !== 0) {
          return;
        }
        const element = event.currentTarget;
        start.current = {
          x: event.clientX,
          y: event.clientY,
          left: element.scrollLeft,
          top: element.scrollTop,
        };
        dragged.current = false;
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const origin = start.current;
        if (origin === null) {
          return;
        }
        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;
        if (!dragged.current && Math.hypot(dx, dy) < DRAG_THRESHOLD) {
          return;
        }
        dragged.current = true;
        event.currentTarget.scrollLeft = origin.left - dx;
        event.currentTarget.scrollTop = origin.top - dy;
      },
      onPointerUp: () => {
        start.current = null;
      },
      onPointerCancel: () => {
        start.current = null;
      },
      onPointerLeave: () => {
        start.current = null;
      },
    },
  };
}
