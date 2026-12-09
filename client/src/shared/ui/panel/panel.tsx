import { useId } from 'react';
import type { ReactNode } from 'react';

import styles from './panel.module.css';

export interface PanelProps {
  /** Visible heading; it also names the panel. */
  readonly title?: string;
  readonly headingLevel?: 2 | 3;
  /** Accessible name when there is no visible title. */
  readonly label?: string;
  readonly children: ReactNode;
}

/** Outlined surface with an optional heading. */
export function Panel({ title, headingLevel = 2, label, children }: PanelProps): ReactNode {
  const titleId = useId();
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <section
      className={styles.panel}
      {...(title === undefined ? {} : { 'aria-labelledby': titleId })}
      {...(title === undefined && label !== undefined ? { 'aria-label': label } : {})}
    >
      {title !== undefined && (
        <Heading id={titleId} className={styles.title}>
          {title}
        </Heading>
      )}
      {children}
    </section>
  );
}
