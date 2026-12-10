import type { ReactNode } from 'react';

import { ChannelLabel } from '@/entities/channel';
import type { Channel } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';
import { Button, ConfirmDialog, useToast } from '@/shared/ui';

import type { CheckOutcome } from '../model/check-outcome';
import type { useMoveChannel } from '../model/use-channel-mutations';
import { useDeleteChannel } from '../model/use-channel-mutations';

import { ChannelCheck } from './channel-check';
import { ChannelDialog } from './channel-dialog';

import styles from './manage-channels.module.css';

interface ChannelRowProps {
  readonly channel: Channel;
  readonly index: number;
  readonly channels: readonly Channel[];
  readonly outcome: CheckOutcome | undefined;
  readonly onCheck: (channel: Channel) => void;
  readonly checking: boolean;
  /** The move mutation shared by every row. */
  readonly move: ReturnType<typeof useMoveChannel>;
}

/** One channel with its actions (move, check, edit, delete) and the outcome of its last check. */
export function ChannelRow({
  channel,
  index,
  channels,
  outcome,
  onCheck,
  checking,
  move,
}: ChannelRowProps): ReactNode {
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
            triggerSize="sm"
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
      {outcome !== undefined && <ChannelCheck outcome={outcome} />}
    </li>
  );
}
