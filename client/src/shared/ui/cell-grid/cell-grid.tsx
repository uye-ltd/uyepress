import type { ReactNode } from 'react';

import styles from './cell-grid.module.css';

export interface CellGridProps {
  /**
   * `quad` is four equal cells, two when narrow and one when very narrow; `fit` packs as many
   * cells of at least 12rem as the width allows.
   */
  readonly layout?: 'quad' | 'fit';
  /** Renders a list; its children must be `Cell`s with `as="li"`. */
  readonly list?: boolean;
  readonly children: ReactNode;
}

/** Ruled grid of cells that share single outlines, like a catalogue card. */
export function CellGrid({ layout = 'fit', list = false, children }: CellGridProps): ReactNode {
  const Grid = list ? 'ul' : 'div';
  return (
    <div className={styles.frame}>
      <Grid className={styles.grid} data-layout={layout}>
        {children}
      </Grid>
    </div>
  );
}

export interface CellProps {
  readonly as?: 'div' | 'li';
  readonly children: ReactNode;
}

/** One cell of a `CellGrid`. */
export function Cell({ as: Tag = 'div', children }: CellProps): ReactNode {
  return <Tag className={styles.cell}>{children}</Tag>;
}
