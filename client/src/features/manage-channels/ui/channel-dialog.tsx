import { useState } from 'react';
import type { ReactNode } from 'react';

import type { Channel } from '@/entities/channel';
import { Dialog } from '@/shared/ui';

import { ChannelForm } from './channel-form';

import styles from './manage-channels.module.css';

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
            Edit<span className={styles.visuallyHidden}> {channel.title}</span>
          </>
        )
      }
      triggerVariant={channel === undefined ? 'primary' : 'secondary'}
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
