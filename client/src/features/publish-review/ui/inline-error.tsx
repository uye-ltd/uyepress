import type { ReactNode } from 'react';

import styles from './publish-controls.module.css';

/** Failure shown in place, announced to assistive technology. */
export function InlineError({
  title,
  description,
}: {
  readonly title: string;
  readonly description: string;
}): ReactNode {
  return (
    <div className={styles.inlineError} role="alert" data-selectable>
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}
