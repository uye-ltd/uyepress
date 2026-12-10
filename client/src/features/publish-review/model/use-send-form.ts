import { useState } from 'react';

import type { Channel } from '@/entities/channel';
import type { Review } from '@/entities/review';

import { pickChannels } from './last-channel';
import type { ChannelPurpose } from './last-channel';
import type { PublishErrorMessage } from './publish-error';
import { useSendActions } from './use-send-actions';
import type { SendActions } from './use-send-actions';

export interface SendFormOptions {
  readonly review: Review;
  readonly channels: readonly Channel[];
  readonly purpose: ChannelPurpose;
  readonly preferredChannelId?: string | null;
  readonly blocked: boolean;
  readonly saveDraft: () => Promise<boolean>;
  /** Closes the dialog; called only after a successful send. */
  readonly onClose: () => void;
  /** Tells the dialog whether a send is running, so it can refuse to close. */
  readonly onBusyChange: (busy: boolean) => void;
}

/** Shared state of the dialog forms: the channel choice, the send and its failure. */
export function useSendForm({
  review,
  channels,
  purpose,
  preferredChannelId,
  blocked,
  saveDraft,
  onClose,
  onBusyChange,
}: SendFormOptions) {
  const send = useSendActions(review, saveDraft);
  const { options, initialId } = pickChannels(channels, purpose, preferredChannelId);
  const [channelId, setChannelId] = useState(initialId);
  const [failure, setFailure] = useState<PublishErrorMessage | undefined>(undefined);
  const channel = blocked || send.busy ? undefined : options.find((item) => item.id === channelId);

  /** Runs a send and closes the dialog on success; a failure stays in the form. */
  const submit = async (
    action: (actions: SendActions, target: Channel) => Promise<PublishErrorMessage | undefined>,
    target: Channel,
  ): Promise<void> => {
    setFailure(undefined);
    onBusyChange(true);
    let outcome: PublishErrorMessage | undefined;
    try {
      outcome = await action(send, target);
    } finally {
      onBusyChange(false);
    }
    setFailure(outcome);
    if (outcome === undefined) {
      onClose();
    }
  };

  return { busy: send.busy, options, channelId, setChannelId, channel, failure, submit };
}
