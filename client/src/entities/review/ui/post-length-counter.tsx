import type { ReactNode } from 'react';

import { lengthState } from '../model/length-state';

import styles from './post-length-counter.module.css';

export interface PostLengthCounterProps {
  /** UTF-16 length of the rendered post. */
  readonly length: number;
  readonly limit: number;
  /** Whether a newer render is on its way. */
  readonly stale?: boolean;
  /** Uses the colors of the dark review header. */
  readonly onSpine?: boolean;
}

/** `length / limit` of a post, colored near and over the limit. */
export function PostLengthCounter({
  length,
  limit,
  stale = false,
  onSpine = false,
}: PostLengthCounterProps): ReactNode {
  const state = lengthState(length, limit);
  const note = state === 'over' ? ', over the limit' : state === 'near' ? ', near the limit' : '';
  return (
    <span
      className={styles.counter}
      data-state={state}
      data-on-spine={onSpine ? '' : undefined}
      aria-busy={stale}
      aria-label={`Post length ${String(length)} of ${String(limit)} characters${note}`}
    >
      {length} / {limit}
    </span>
  );
}
