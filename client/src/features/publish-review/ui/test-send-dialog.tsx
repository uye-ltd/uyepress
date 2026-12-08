import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { channelQueries, useChannelRepository } from '@/entities/channel';
import type { Channel } from '@/entities/channel';
import type { Review } from '@/entities/review';
import { Button, Dialog } from '@/shared/ui';

import { pickChannels } from '../model/last-channel';
import type { PublishErrorMessage } from '../model/publish-error';
import { useSendActions } from '../model/use-send-actions';

import { ChannelPicker } from './channel-picker';
import { ChannelsState } from './channels-state';
import { InlineError } from './inline-error';

import styles from './publish-controls.module.css';

export interface TestSendDialogProps {
  readonly review: Review;
  readonly blocked: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly saveDraft: () => Promise<boolean>;
}

/** Dialog that sends the post to a channel as a test, without publishing the review. */
export function TestSendDialog(props: TestSendDialogProps): ReactNode {
  const channels = useQuery({
    ...channelQueries.list(useChannelRepository()),
    enabled: props.open,
  });
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Send a test post"
      description="The post goes to the chosen chat; the review stays as it is."
    >
      {props.open &&
        (channels.isSuccess ? (
          <TestSendForm {...props} channels={channels.data} />
        ) : (
          <ChannelsState error={channels.error} />
        ))}
    </Dialog>
  );
}

function TestSendForm({
  review,
  onOpenChange,
  saveDraft,
  blocked,
  channels,
}: TestSendDialogProps & { readonly channels: readonly Channel[] }): ReactNode {
  const send = useSendActions(review, saveDraft);
  const { options, initialId } = pickChannels(channels, 'test');
  const [channelId, setChannelId] = useState(initialId);
  const [failure, setFailure] = useState<PublishErrorMessage | undefined>(undefined);
  const channel = blocked || send.busy ? undefined : options.find((item) => item.id === channelId);

  const submit = async (target: Channel): Promise<void> => {
    setFailure(undefined);
    const outcome = await send.testSend(target);
    setFailure(outcome);
    if (outcome === undefined) {
      onOpenChange(false);
    }
  };

  return (
    <form
      className={styles.form}
      aria-label="Test send"
      onSubmit={(event) => {
        event.preventDefault();
        if (channel !== undefined) {
          void submit(channel);
        }
      }}
    >
      <ChannelPicker channels={options} value={channelId} onChange={setChannelId} />
      {failure !== undefined && <InlineError {...failure} />}
      <div className={styles.formActions}>
        <Button
          variant="secondary"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={channel === undefined}>
          Send test
        </Button>
      </div>
    </form>
  );
}
