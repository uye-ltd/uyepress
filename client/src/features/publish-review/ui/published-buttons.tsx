import type { ReactNode } from 'react';

import { Button } from '@/shared/ui';

import type { StatusButtonsProps } from './status-buttons-props';

/** Update action of a published post. */
export function PublishedButtons({
  send,
  sendable,
  changed,
  report,
}: StatusButtonsProps): ReactNode {
  return (
    <Button
      size="sm"
      {...sendable}
      disabled={sendable.disabled || !changed}
      title={changed ? undefined : 'No changes since the post was sent'}
      onClick={() => {
        report(send.updatePost());
      }}
    >
      Update post
    </Button>
  );
}
