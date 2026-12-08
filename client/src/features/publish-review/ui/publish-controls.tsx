import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import { describeProblem, hasUnpublishedChanges } from '@/entities/review';
import type { RenderedPost, Review } from '@/entities/review';
import { Button, useToast } from '@/shared/ui';

import type { PublishErrorMessage } from '../model/publish-error';
import { useSendActions } from '../model/use-send-actions';
import type { SendActions } from '../model/use-send-actions';

import { PublicationSummary } from './publication-summary';
import { PublishDialog } from './publish-dialog';
import { TestSendDialog } from './test-send-dialog';

import styles from './publish-controls.module.css';

export interface PublishControlsProps {
  readonly review: Review;
  /** The latest render of the draft; publishing waits for it and is blocked by its problems. */
  readonly post: RenderedPost | undefined;
  /** Whether the draft has edits the server does not have yet. */
  readonly hasPendingEdits: boolean;
  /** Saves pending edits; resolves to whether the server has all of them. */
  readonly saveDraft: () => Promise<boolean>;
}

type OpenDialog = 'now' | 'schedule' | 'test' | null;

function blockedReason(post: RenderedPost | undefined): string | undefined {
  if (post === undefined) {
    return 'Waiting for the post preview.';
  }
  if (post.problems.length === 0) {
    return undefined;
  }
  return `Fix first: ${post.problems.map((problem) => describeProblem(problem, post)).join(' ')}`;
}

interface StatusButtonsProps {
  readonly review: Review;
  readonly send: SendActions;
  /** Props of buttons that send the post: disabled and described while it is blocked. */
  readonly sendable: { readonly disabled: boolean; readonly 'aria-describedby'?: string };
  readonly changed: boolean;
  readonly open: (dialog: OpenDialog) => void;
  readonly report: (outcome: Promise<PublishErrorMessage | undefined>) => void;
}

function DraftButtons({ sendable, open }: StatusButtonsProps): ReactNode {
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        {...sendable}
        onClick={() => {
          open('schedule');
        }}
      >
        Schedule
      </Button>
      <Button
        size="sm"
        {...sendable}
        onClick={() => {
          open('now');
        }}
      >
        Publish
      </Button>
    </>
  );
}

function PendingButtons({ review, send, sendable, open, report }: StatusButtonsProps): ReactNode {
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

function PublishedButtons({ send, sendable, changed, report }: StatusButtonsProps): ReactNode {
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

const STATUS_BUTTONS: Record<Review['status'], (props: StatusButtonsProps) => ReactNode> = {
  draft: DraftButtons,
  scheduled: PendingButtons,
  missed: PendingButtons,
  published: PublishedButtons,
};

/** Publishing actions for the review's status: publish or schedule, test send, cancel, update. */
export function PublishControls({
  review,
  post,
  hasPendingEdits,
  saveDraft,
}: PublishControlsProps): ReactNode {
  const send = useSendActions(review, saveDraft);
  const toast = useToast();
  const reasonId = useId();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const reason = blockedReason(post);
  const sendable = {
    disabled: reason !== undefined || send.busy,
    ...(reason === undefined ? {} : { 'aria-describedby': reasonId }),
  };
  const report = (outcome: Promise<PublishErrorMessage | undefined>): void => {
    void outcome.then((failure) => {
      if (failure !== undefined) {
        toast.show({ ...failure, type: 'error' });
      }
    });
  };
  const close = (open: boolean): void => {
    if (!open) {
      setDialog(null);
    }
  };
  const Buttons = STATUS_BUTTONS[review.status];

  return (
    <section className={styles.root} aria-label="Publishing">
      <PublicationSummary review={review} />
      <div className={styles.buttons}>
        <Button
          variant="secondary"
          size="sm"
          {...sendable}
          onClick={() => {
            setDialog('test');
          }}
        >
          Test send
        </Button>
        <Buttons
          review={review}
          send={send}
          sendable={sendable}
          changed={hasPendingEdits || hasUnpublishedChanges(review)}
          open={setDialog}
          report={report}
        />
      </div>
      {reason !== undefined && (
        <p id={reasonId} className={styles.reason}>
          {reason}
        </p>
      )}
      <PublishDialog
        review={review}
        open={dialog === 'now' || dialog === 'schedule'}
        initialWhen={dialog === 'schedule' ? 'schedule' : 'now'}
        onOpenChange={close}
        saveDraft={saveDraft}
        blocked={reason !== undefined}
      />
      <TestSendDialog
        review={review}
        open={dialog === 'test'}
        onOpenChange={close}
        saveDraft={saveDraft}
        blocked={reason !== undefined}
      />
    </section>
  );
}
