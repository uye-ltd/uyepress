import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { Panel } from '@/shared/ui';

import styles from './not-found-page.module.css';

/** Shown for unknown URLs. */
export function NotFoundPage(): ReactNode {
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>Page not found</h1>
      <Panel label="Where to go">
        <p className={styles.text}>Nothing lives at this address.</p>
        <Link to="/" className={styles.link}>
          Go home
        </Link>
      </Panel>
    </section>
  );
}
