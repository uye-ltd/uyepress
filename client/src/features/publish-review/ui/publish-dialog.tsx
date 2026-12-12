import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import type { ReactNode } from 'react';

import { channelQueries, useChannelRepository } from '@/entities/channel';
import type { Review } from '@/entities/review';
import { Dialog } from '@/shared/ui';

import { ChannelsState } from './channels-state';
import { PublishForm } from './publish-form';
import type { PublishWhen } from './publish-form';

export interface PublishDialogProps {
  readonly review: Review;
  readonly blocked: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialWhen: PublishWhen;
  /** Saves pending edits; resolves to whether the server has all of them. */
  readonly saveDraft: () => Promise<boolean>;
}

/** Dialog that publishes a review now or schedules it: channel, silent, and time. */
export function PublishDialog(props: PublishDialogProps): ReactNode {
  const busy = useRef(false);
  const channels = useQuery({
    ...channelQueries.list(useChannelRepository()),
    enabled: props.open,
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        // The failure is shown by the form, so it must stay mounted while a send runs.
        if (open || !busy.current) {
          props.onOpenChange(open);
        }
      }}
      title={props.initialWhen === 'now' ? 'Publish the post' : 'Schedule the post'}
    >
      {/* Mounted only while open, so each opening starts from fresh values. */}
      {props.open &&
        (channels.isSuccess ? (
          <PublishForm
            {...props}
            channels={channels.data}
            onBusyChange={(next) => {
              busy.current = next;
            }}
          />
        ) : (
          <ChannelsState error={channels.error} />
        ))}
    </Dialog>
  );
}
