import { useId } from 'react';
import type { ReactNode } from 'react';

import { hasUnpublishedChanges } from '@/entities/review';
import type { RenderedPost, Review } from '@/entities/review';
import { Button, SectionLabel } from '@/shared/ui';

import { blockedReason, isBlocked, sendableProps } from '../model/blocked-reason';
import { usePublishDialogs } from '../model/use-publish-dialogs';
import { useSendActions } from '../model/use-send-actions';

import { PublicationSummary } from './publication-summary';
import { PublishDialog } from './publish-dialog';
import { STATUS_BUTTONS } from './status-buttons';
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

/** Publishing actions for the review's status: publish or schedule, test send, cancel, update. */
export function PublishControls({
  review,
  post,
  hasPendingEdits,
  saveDraft,
}: PublishControlsProps): ReactNode {
  const send = useSendActions(review, saveDraft);
  const dialogs = usePublishDialogs();
  const reasonId = useId();
  const reason = blockedReason(post);
  const blocked = isBlocked(post);
  const sendable = sendableProps(reason, send.busy || blocked, reasonId);
  const Buttons = STATUS_BUTTONS[review.status];
  const hasSummary = review.publication !== null && review.status !== 'draft';

  return (
    <section className={styles.root} aria-label="Publishing">
      <div className={styles.lead}>
        {hasSummary ? (
          <PublicationSummary review={review} />
        ) : (
          <SectionLabel>Publishing</SectionLabel>
        )}
      </div>
      <div className={styles.buttons}>
        <Button
          variant="secondary"
          size="sm"
          {...sendable}
          onClick={() => {
            dialogs.open('test');
          }}
        >
          Test send
        </Button>
        <Buttons
          review={review}
          send={send}
          sendable={sendable}
          changed={hasPendingEdits || hasUnpublishedChanges(review)}
          open={dialogs.open}
          report={dialogs.report}
        />
      </div>
      {reason !== undefined && (
        <p id={reasonId} className={styles.reason} data-selectable>
          {reason}
        </p>
      )}
      <PublishDialog
        review={review}
        open={dialogs.dialog === 'now' || dialogs.dialog === 'schedule'}
        initialWhen={dialogs.dialog === 'schedule' ? 'schedule' : 'now'}
        onOpenChange={dialogs.onOpenChange}
        saveDraft={saveDraft}
        blocked={blocked}
      />
      <TestSendDialog
        review={review}
        open={dialogs.dialog === 'test'}
        onOpenChange={dialogs.onOpenChange}
        saveDraft={saveDraft}
        blocked={blocked}
      />
    </section>
  );
}
