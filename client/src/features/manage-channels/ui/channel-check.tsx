import type { ReactNode } from 'react';

import type { CheckOutcome } from '../model/check-outcome';

import styles from './manage-channels.module.css';

/** What a check found: that the bot can post, what blocks it, or why the check failed. */
export function ChannelCheck({ outcome }: { readonly outcome: CheckOutcome }): ReactNode {
  if ('error' in outcome) {
    return (
      <p className={styles.checkFailed} role="status" data-selectable>
        {outcome.error}
      </p>
    );
  }
  const name = [outcome.title, outcome.username === null ? null : `@${outcome.username}`]
    .filter(Boolean)
    .join(' ');
  return outcome.ok ? (
    <p className={styles.checkOk} role="status" data-selectable>
      The bot can post{name === '' ? '' : ` to ${name}`}.
    </p>
  ) : (
    <div className={styles.checkFailed} role="status" data-selectable>
      <span>The bot cannot post{name === '' ? '' : ` to ${name}`}:</span>
      <ul>
        {outcome.problems.map((problem) => (
          <li key={problem.code}>{problem.message}</li>
        ))}
      </ul>
    </div>
  );
}
