import type { ReactNode } from 'react';

import type { Channel } from '@/entities/channel';
import { SelectField } from '@/shared/ui';

/** Channel select; tells the author to add a channel when there is none. */
export function ChannelPicker({
  channels,
  value,
  onChange,
}: {
  readonly channels: readonly Channel[];
  readonly value: string | undefined;
  readonly onChange: (channelId: string) => void;
}): ReactNode {
  if (channels.length === 0 || value === undefined) {
    return (
      <p role="alert" data-selectable>
        No channels yet. Add one in Settings first.
      </p>
    );
  }
  return (
    <SelectField
      label="Channel"
      value={value}
      options={channels.map((channel) => ({
        value: channel.id,
        label: channel.is_test ? `${channel.title} (test)` : channel.title,
      }))}
      onValueChange={onChange}
    />
  );
}
