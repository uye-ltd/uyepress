import type { ReactNode } from 'react';

import { APP_NAME } from '@/shared/config';

import styles from './home-page.module.css';

/** Landing page. */
export function HomePage(): ReactNode {
  return (
    <section className={styles.page}>
      <h1 className={styles.title}>{APP_NAME}</h1>
      <p className={styles.lead}>Music reviews, written here and published to Telegram.</p>
    </section>
  );
}
