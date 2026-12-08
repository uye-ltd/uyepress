import type { ReactNode } from 'react';

import { ChannelManager } from '@/features/manage-channels';

import styles from './settings-page.module.css';

/** Settings: the Telegram channels posts are published to. */
export function SettingsPage(): ReactNode {
  return (
    <section className={styles.page} aria-labelledby="settings-title">
      <h1 id="settings-title" className={styles.title}>
        Settings
      </h1>
      <section className={styles.section} aria-labelledby="channels-title">
        <h2 id="channels-title" className={styles.subtitle}>
          Channels
        </h2>
        <p className={styles.lead}>
          Channels and chats the bot posts to. Test channels come first in the test-send picker; the
          others in the publish dialog.
        </p>
        <ChannelManager />
      </section>
    </section>
  );
}
