import type { ReactNode } from 'react';

import { Panel } from '@/shared/ui';

import { ABOUT_TEXT } from '../model/about-text';

import styles from './about-page.module.css';

/** What uyepress is: album reviews from the uye Telegram channel. */
export function AboutPage(): ReactNode {
  return (
    <section className={styles.page} aria-labelledby="about-title">
      <h1 id="about-title" className={styles.title}>
        About
      </h1>
      <Panel label="About uyepress">
        <div className={styles.text} data-selectable>
          <p className={styles.lead}>{ABOUT_TEXT.lead}</p>
          {ABOUT_TEXT.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </Panel>
    </section>
  );
}
