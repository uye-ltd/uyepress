import type { ReactNode } from 'react';

import { Badge } from '@/shared/ui';

import type { Channel } from '../model/channel';

import styles from './channel-label.module.css';

/** Channel title with its chat ID and a "Test" badge for test channels. */
export function ChannelLabel({ channel }: { readonly channel: Channel }): ReactNode {
  return (
    <span className={styles.label}>
      <span className={styles.title}>{channel.title}</span>
      <code className={styles.chat}>{channel.chat_id}</code>
      {channel.is_test && <Badge tone="info">Test</Badge>}
    </span>
  );
}
