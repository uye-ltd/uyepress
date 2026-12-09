import type { ReactNode } from 'react';

import { Button } from '@/shared/ui';

import type { StatusButtonsProps } from './status-buttons-props';

/** Cancel, reschedule, and publish-now actions of a scheduled or missed post. */
export function PendingButtons({
  review,
  send,
  sendable,
  open,
  report,
}: StatusButtonsProps): ReactNode {
  const publication = review.publication;
  const publishNow = (): void => {
    const channelId = publication?.channel_id ?? null;
    if (channelId === null) {
      open('now');
    } else {
      report(send.publishScheduled(channelId, publication?.silent ?? false));
    }
  };
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={send.busy}
        onClick={() => {
          report(send.unschedule());
        }}
      >
        {review.status === 'missed' ? 'Back to draft' : 'Cancel schedule'}
      </Button>
      <Button
        variant="secondary"
        size="sm"
        {...sendable}
        onClick={() => {
          open('schedule');
        }}
      >
        Reschedule
      </Button>
      <Button size="sm" {...sendable} onClick={publishNow}>
        Publish now
      </Button>
    </>
  );
}
