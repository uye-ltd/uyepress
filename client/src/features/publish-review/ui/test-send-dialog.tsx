import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import type { ReactNode } from 'react';

import { channelQueries, useChannelRepository } from '@/entities/channel';
import type { Channel } from '@/entities/channel';
import type { Review } from '@/entities/review';
import { Button, Dialog } from '@/shared/ui';

import { useSendForm } from '../model/use-send-form';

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
      title="Send a test post"
      description="The post goes to the chosen chat; the review stays as it is."
    >
      {props.open &&
        (channels.isSuccess ? (
          <TestSendForm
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

function TestSendForm({
  review,
  onOpenChange,
  saveDraft,
  blocked,
  channels,
  onBusyChange,
}: TestSendDialogProps & {
  readonly channels: readonly Channel[];
  readonly onBusyChange: (busy: boolean) => void;
}): ReactNode {
  const form = useSendForm({
    review,
    channels,
    purpose: 'test',
    blocked,
    saveDraft,
    onClose: () => {
      onOpenChange(false);
    },
    onBusyChange,
  });
  const { channel } = form;

  return (
    <form
      className={styles.form}
      aria-label="Test send"
      onSubmit={(event) => {
        event.preventDefault();
        if (channel !== undefined) {
          void form.submit((send, to) => send.testSend(to), channel);
        }
      }}
    >
      <ChannelPicker channels={form.options} value={form.channelId} onChange={form.setChannelId} />
      {form.failure !== undefined && <InlineError {...form.failure} />}
      <div className={styles.formActions}>
        <Button
          variant="secondary"
          disabled={form.busy}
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
