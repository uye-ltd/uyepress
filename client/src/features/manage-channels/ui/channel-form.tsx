import { useForm } from '@tanstack/react-form';
import type { ReactNode } from 'react';

import type { Channel } from '@/entities/channel';
import { getErrorMessage } from '@/shared/api';
import { Button, Switch, TextField } from '@/shared/ui';

import { channelSchema } from '../model/schema';
import { useSaveChannel } from '../model/use-channel-mutations';

import styles from './manage-channels.module.css';

export interface ChannelFormProps {
  /** The channel to edit; omit to add one. */
  readonly channel?: Channel;
  readonly onSaved: (channel: Channel) => void;
  readonly onCancel: () => void;
}

function formValues(channel: Channel | undefined) {
  return channel === undefined
    ? { title: '', chat_id: '', is_test: false }
    : { title: channel.title, chat_id: channel.chat_id, is_test: channel.is_test };
}

/** Form of a channel's title, chat ID, and test flag. */
export function ChannelForm({ channel, onSaved, onCancel }: ChannelFormProps): ReactNode {
  const save = useSaveChannel(channel);
  const form = useForm({
    defaultValues: formValues(channel),
    validators: { onSubmit: channelSchema },
    onSubmit: async ({ value }) => {
      onSaved(
        await save.mutateAsync({
          title: value.title.trim(),
          chat_id: value.chat_id.trim(),
          is_test: value.is_test,
        }),
      );
    },
  });

  return (
    <form
      className={styles.form}
      aria-label={channel === undefined ? 'New channel' : 'Edit channel'}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit().catch(() => undefined);
      }}
    >
      <form.Field name="title">
        {(field) => (
          <TextField
            label="Title"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
            placeholder="uye"
          />
        )}
      </form.Field>
      <form.Field name="chat_id">
        {(field) => (
          <TextField
            label="Chat ID"
            name={field.name}
            value={field.state.value}
            onChange={field.handleChange}
            onBlur={field.handleBlur}
            error={field.state.meta.errors[0]?.message}
            placeholder="@channel or -1001234567890"
            description="A public @username, or the numeric ID of a private channel."
          />
        )}
      </form.Field>
      <form.Field name="is_test">
        {(field) => (
          <div className={styles.switchRow}>
            <Switch
              label="Test channel"
              checked={field.state.value}
              onCheckedChange={field.handleChange}
            />
            <span aria-hidden="true">Test channel, for test sends</span>
          </div>
        )}
      </form.Field>
      {save.isError && (
        <p role="alert" className={styles.error} data-selectable>
          {getErrorMessage(save.error)}
        </p>
      )}
      <div className={styles.formActions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button type="submit" disabled={isSubmitting}>
              {channel === undefined ? 'Add channel' : 'Save'}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}
