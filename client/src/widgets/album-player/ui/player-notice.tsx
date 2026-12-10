import type { ReactNode } from 'react';

import styles from './player-row.module.css';

export interface PlayerNoticeProps {
  /** Whether this is a failure. */
  readonly alert?: boolean;
  /** Button that helps. */
  readonly action?: ReactNode;
  readonly children: ReactNode;
}

/** Message in the place of the seek bar: why nothing plays and what to do. */
export function PlayerNotice({ alert = false, action, children }: PlayerNoticeProps): ReactNode {
  return (
    <div className={styles.row}>
      <p
        className={styles.notice}
        role={alert ? 'alert' : undefined}
        data-alert={alert || undefined}
        data-selectable={alert || undefined}
      >
        {children}
      </p>
      {action}
    </div>
  );
}
