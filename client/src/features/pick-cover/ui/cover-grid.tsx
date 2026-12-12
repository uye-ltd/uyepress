import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';

import { CoverTile } from './cover-tile';

import styles from './cover-grid.module.css';

export interface CoverGridProps {
  readonly covers: readonly Cover[];
  /** The cover on display. */
  readonly shownId: string;
  /** The cover the review uses. */
  readonly selectedId: string | null;
  readonly onShow: (id: string) => void;
  /** Tile after the covers, such as the upload button. */
  readonly lastTile: ReactNode;
}

/** All covers of a review as tiles that show them; the tile on display is kept in view. */
export function CoverGrid({
  covers,
  shownId,
  selectedId,
  onShow,
  lastTile,
}: CoverGridProps): ReactNode {
  const list = useRef<HTMLUListElement>(null);

  // Scrolls only the list: `scrollIntoView` would also move the page on narrow screens.
  useLayoutEffect(() => {
    const element = list.current;
    const tile = element?.querySelector('[aria-current]');
    if (!element || !tile) {
      return;
    }
    const outer = element.getBoundingClientRect();
    const inner = tile.getBoundingClientRect();
    if (inner.top < outer.top) {
      element.scrollTop -= outer.top - inner.top;
    } else if (inner.bottom > outer.bottom) {
      element.scrollTop += inner.bottom - outer.bottom;
    }
  }, [shownId]);

  return (
    <ul ref={list} className={styles.grid} aria-label="All covers">
      {covers.map((cover, index) => (
        <li key={cover.id} className={styles.item}>
          <CoverTile
            cover={cover}
            position={index + 1}
            shown={cover.id === shownId}
            selected={cover.id === selectedId}
            onShow={() => {
              onShow(cover.id);
            }}
          />
        </li>
      ))}
      <li className={styles.item}>{lastTile}</li>
    </ul>
  );
}
