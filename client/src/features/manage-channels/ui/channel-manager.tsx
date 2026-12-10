import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { channelQueries, useChannelRepository } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';
import { ErrorState, Spinner } from '@/shared/ui';

import { useChannelChecks } from '../model/use-channel-checks';
import { useMoveChannel } from '../model/use-channel-mutations';

import { ChannelDialog } from './channel-dialog';
import { ChannelRow } from './channel-row';

import styles from './manage-channels.module.css';

/** Channel list with add, edit, delete, reorder, and a check of the bot's rights. */
export function ChannelManager(): ReactNode {
  const channels = useQuery(channelQueries.list(useChannelRepository()));
  const checks = useChannelChecks();
  // One move at a time: a second one would start from the order before the first.
  const move = useMoveChannel();

  return (
    <div className={styles.root}>
      {checks.telegramMissing && (
        <div className={styles.notice} role="alert" data-selectable>
          <strong>Telegram is not configured.</strong>
          <span>
            Set <code>UYEPRESS_TELEGRAM__BOT_TOKEN</code> in the server environment and restart the
            server. Channels can be added now; checking and publishing need the bot.
          </span>
        </div>
      )}
      <div className={styles.toolbar}>
        <ChannelDialog />
      </div>
      {channels.isPending ? (
        <Spinner label="Loading channels" />
      ) : channels.isError ? (
        <ErrorState
          title="Could not load channels"
          message={getErrorMessage(channels.error)}
          onRetry={() => void channels.refetch()}
        />
      ) : channels.data.length === 0 ? (
        <p className={styles.empty}>No channels yet. Add the channel the bot posts to.</p>
      ) : (
        <ul className={styles.list} aria-label="Channels">
          {channels.data.map((channel, index) => (
            <ChannelRow
              key={channel.id}
              channel={channel}
              index={index}
              channels={channels.data}
              outcome={checks.outcomeOf(channel)}
              onCheck={checks.runCheck}
              checking={checks.isChecking(channel)}
              move={move}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
