import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Channel } from '@/entities/channel';
import { Dialog, VisuallyHidden } from '@/shared/ui';

import { ChannelForm } from './channel-form';

/** Button that opens the channel form in a dialog: "Add channel", or "Edit" for `channel`. */
export function ChannelDialog({ channel }: { readonly channel?: Channel }): ReactNode {
  const [open, setOpen] = useState(false);
  const close = (): void => {
    setOpen(false);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        channel === undefined ? (
          'Add channel'
        ) : (
          <>
            Edit<VisuallyHidden> {channel.title}</VisuallyHidden>
          </>
        )
      }
      triggerVariant={channel === undefined ? 'primary' : 'secondary'}
      triggerSize={channel === undefined ? 'md' : 'sm'}
      title={channel === undefined ? 'Add a channel' : 'Edit the channel'}
      description="The bot must be an administrator of the channel with the Post messages right."
    >
      {open && (
        <ChannelForm
          {...(channel === undefined ? {} : { channel })}
          onSaved={close}
          onCancel={close}
        />
      )}
    </Dialog>
  );
}
