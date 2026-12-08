import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import {
  ChannelLabel,
  channelQueries,
  TelegramNotConfiguredError,
  useChannelRepository,
} from '@/entities/channel';
import type { Channel, ChannelCheck } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';
import { Button, ConfirmDialog, ErrorState, Spinner, useToast } from '@/shared/ui';

import { useCheckChannel, useDeleteChannel, useMoveChannel } from '../model/use-channel-mutations';

import { ChannelDialog } from './channel-dialog';

import styles from './manage-channels.module.css';

type CheckOutcome = ChannelCheck | { readonly error: string };

function CheckResult({ outcome }: { readonly outcome: CheckOutcome }): ReactNode {
  if ('error' in outcome) {
    return (
      <p className={styles.checkFailed} role="status">
        {outcome.error}
      </p>
    );
  }
  const name = [outcome.title, outcome.username === null ? null : `@${outcome.username}`]
    .filter(Boolean)
    .join(' ');
  return outcome.ok ? (
    <p className={styles.checkOk} role="status">
      The bot can post{name === '' ? '' : ` to ${name}`}.
    </p>
  ) : (
    <div className={styles.checkFailed} role="status">
      <span>The bot cannot post{name === '' ? '' : ` to ${name}`}:</span>
      <ul>
        {outcome.problems.map((problem) => (
          <li key={problem.code}>{problem.message}</li>
        ))}
      </ul>
    </div>
  );
}

interface RowProps {
  readonly channel: Channel;
  readonly index: number;
  readonly channels: readonly Channel[];
  readonly outcome: CheckOutcome | undefined;
  readonly onCheck: (channel: Channel) => void;
  readonly checking: boolean;
}

function ChannelRow({ channel, index, channels, outcome, onCheck, checking }: RowProps): ReactNode {
  const move = useMoveChannel();
  const remove = useDeleteChannel();
  const toast = useToast();
  const reportFailure = (title: string) => (error: unknown) => {
    toast.show({ title, description: getErrorMessage(error), type: 'error' });
  };
  const moveBy = (offset: -1 | 1): void => {
    move
      .mutateAsync({ channels, index, offset })
      .catch(reportFailure('Could not move the channel'));
  };
  return (
    <li className={styles.row}>
      <div className={styles.rowMain}>
        <ChannelLabel channel={channel} />
        <div className={styles.rowActions}>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Move ${channel.title} up`}
            disabled={index === 0 || move.isPending}
            onClick={() => {
              moveBy(-1);
            }}
          >
            ↑
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Move ${channel.title} down`}
            disabled={index === channels.length - 1 || move.isPending}
            onClick={() => {
              moveBy(1);
            }}
          >
            ↓
          </Button>
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Check ${channel.title}`}
            disabled={checking}
            onClick={() => {
              onCheck(channel);
            }}
          >
            Check
          </Button>
          <ChannelDialog channel={channel} />
          <ConfirmDialog
            trigger="Delete"
            triggerLabel={`Delete ${channel.title}`}
            title="Delete this channel?"
            description={`${channel.title} will be removed from the list. Posts already sent stay in Telegram.`}
            confirmLabel="Delete"
            onConfirm={() =>
              remove.mutateAsync(channel.id).catch(reportFailure('Could not delete the channel'))
            }
          />
        </div>
      </div>
      {outcome !== undefined && <CheckResult outcome={outcome} />}
    </li>
  );
}

/** Channel list with add, edit, delete, reorder, and a check of the bot's rights. */
export function ChannelManager(): ReactNode {
  const channels = useQuery(channelQueries.list(useChannelRepository()));
  const check = useCheckChannel();
  const [outcomes, setOutcomes] = useState<Readonly<Record<string, CheckOutcome>>>({});
  const [telegramMissing, setTelegramMissing] = useState(false);

  const runCheck = (channel: Channel): void => {
    check.mutateAsync(channel.id).then(
      (result) => {
        setTelegramMissing(false);
        setOutcomes((current) => ({ ...current, [channel.id]: result }));
      },
      (error: unknown) => {
        const missing = error instanceof TelegramNotConfiguredError;
        setTelegramMissing(missing);
        setOutcomes((current) => ({
          ...current,
          [channel.id]: { error: missing ? 'Telegram is not configured.' : getErrorMessage(error) },
        }));
      },
    );
  };

  return (
    <div className={styles.root}>
      {telegramMissing && (
        <div className={styles.notice} role="alert">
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
              outcome={outcomes[channel.id]}
              onCheck={runCheck}
              checking={check.isPending && check.variables === channel.id}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
