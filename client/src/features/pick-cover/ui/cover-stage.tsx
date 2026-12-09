import { useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';

import type { Cover } from '@/entities/cover';

import { useDragPan } from '../model/use-drag-pan';

import styles from './cover-stage.module.css';

export interface CoverStageProps {
  readonly cover: Cover;
  /** 1-based position, for the image's text alternative. */
  readonly position: number;
  readonly count: number;
  readonly zoom: number;
  readonly zoomed: boolean;
  readonly onToggleZoom: () => void;
}

/** The cover as a square, scrollable and draggable when zoomed; a click toggles 1x and 2x. */
export function CoverStage({
  cover,
  position,
  count,
  zoom,
  zoomed,
  onToggleZoom,
}: CoverStageProps): ReactNode {
  const frame = useRef<HTMLDivElement>(null);
  const previousZoom = useRef(zoom);
  const pan = useDragPan();

  // Keep the point at the centre of the view in place while the zoom changes.
  useLayoutEffect(() => {
    const element = frame.current;
    const before = previousZoom.current;
    previousZoom.current = zoom;
    if (element === null || before === zoom) {
      return;
    }
    const centre = (offset: number, size: number): number => (offset + size / 2) / (size * before);
    const place = (ratio: number, size: number): number => ratio * size * zoom - size / 2;
    const { clientWidth, clientHeight, scrollLeft, scrollTop } = element;
    element.scrollLeft = place(centre(scrollLeft, clientWidth), clientWidth);
    element.scrollTop = place(centre(scrollTop, clientHeight), clientHeight);
  }, [zoom]);

  return (
    <div ref={frame} className={styles.frame} data-zoomed={zoomed || undefined} {...pan.handlers}>
      <button
        type="button"
        className={styles.zoom}
        style={{ '--zoom': zoom } as CSSProperties}
        aria-label="Zoom cover"
        aria-pressed={zoomed}
        onClick={() => {
          if (!pan.wasDragged()) {
            onToggleZoom();
          }
        }}
      >
        <img
          className={styles.image}
          src={cover.image_url}
          alt={`Cover ${String(position)} of ${String(count)}`}
          draggable={false}
        />
      </button>
    </div>
  );
}
