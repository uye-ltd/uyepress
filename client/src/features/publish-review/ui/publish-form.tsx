import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Channel } from '@/entities/channel';
import type { Review } from '@/entities/review';
import { Button, SegmentedControl, Switch, TextField } from '@/shared/ui';

import { pickChannels } from '../model/last-channel';
import type { PublishErrorMessage } from '../model/publish-error';
import { parseScheduleTime, suggestScheduleTime, toLocalInputValue } from '../model/schedule-time';
import { useSendActions } from '../model/use-send-actions';

import { ChannelPicker } from './channel-picker';
import { InlineError } from './inline-error';

import styles from './publish-controls.module.css';

/** Whether the post goes out now or at a chosen time. */
export type PublishWhen = 'now' | 'schedule';

const WHEN_OPTIONS = [
  { value: 'now', label: 'Now' },
  { value: 'schedule', label: 'Later' },
] as const;

export interface PublishFormProps {
  readonly review: Review;
  readonly channels: readonly Channel[];
  readonly blocked: boolean;
  readonly initialWhen: PublishWhen;
  readonly onOpenChange: (open: boolean) => void;
  /** Saves pending edits; resolves to whether the server has all of them. */
  readonly saveDraft: () => Promise<boolean>;
}

function initialTime(review: Review): string {
  const scheduled = review.publication?.scheduled_at;
  const date =
    typeof scheduled === 'string' && Date.parse(scheduled) > Date.now()
      ? new Date(scheduled)
      : suggestScheduleTime(new Date());
  return toLocalInputValue(date);
}

/** Form of the publish dialog: channel, when, silent, and the buttons. */
export function PublishForm({
  review,
  onOpenChange,
  initialWhen,
  saveDraft,
  blocked,
  channels,
}: PublishFormProps): ReactNode {
  const send = useSendActions(review, saveDraft);
  const { options, initialId } = pickChannels(channels, 'publish', review.publication?.channel_id);
  const [when, setWhen] = useState<PublishWhen>(initialWhen);
  const [channelId, setChannelId] = useState(initialId);
  const [silent, setSilent] = useState(Boolean(review.publication?.silent));
  const [time, setTime] = useState(() => initialTime(review));
  const [minTime] = useState(() => toLocalInputValue(new Date()));
  const [timeError, setTimeError] = useState<string | undefined>(undefined);
  const [failure, setFailure] = useState<PublishErrorMessage | undefined>(undefined);
  const channel = blocked || send.busy ? undefined : options.find((item) => item.id === channelId);

  const submit = async (target: Channel): Promise<void> => {
    const schedule = when === 'schedule' ? parseScheduleTime(time, new Date()) : undefined;
    if (schedule !== undefined && 'error' in schedule) {
      setTimeError(schedule.error);
      return;
    }
    setTimeError(undefined);
    setFailure(undefined);
    const outcome =
      schedule === undefined
        ? await send.publish(target, silent)
        : await send.schedule(target, silent, schedule.at);
    setFailure(outcome);
    if (outcome === undefined) {
      onOpenChange(false);
    }
  };

  return (
    <form
      className={styles.form}
      aria-label="Publish"
      onSubmit={(event) => {
        event.preventDefault();
        if (channel !== undefined) {
          void submit(channel);
        }
      }}
    >
      <ChannelPicker channels={options} value={channelId} onChange={setChannelId} />
      <SegmentedControl label="When" value={when} options={WHEN_OPTIONS} onValueChange={setWhen} />
      {when === 'schedule' && (
        <TextField
          label="Date and time"
          type="datetime-local"
          value={time}
          min={minTime}
          onChange={setTime}
          error={timeError}
          description="Your local time."
        />
      )}
      <div className={styles.switchRow}>
        <Switch label="Send silently" checked={silent} onCheckedChange={setSilent} />
        <span aria-hidden="true">Send silently, without a notification sound</span>
      </div>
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
          {when === 'now' ? 'Publish now' : 'Schedule'}
        </Button>
      </div>
    </form>
  );
}
