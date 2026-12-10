import type { ReactNode } from 'react';

import { lastSentAt } from '@/entities/review';
import type { Publication, Review } from '@/entities/review';

import { formatDateTime } from '../model/schedule-time';

import styles from './publish-controls.module.css';

const inChannel = (publication: Publication): string =>
  publication.channel_title === null ? '' : ` in ${publication.channel_title}`;

function Published({ publication }: { readonly publication: Publication }): ReactNode {
  const sentAt = lastSentAt(publication);
  return (
    <p className={styles.summary}>
      {publication.edited_at === null ? 'Published' : 'Edited'}
      {sentAt === null ? '' : ` ${formatDateTime(sentAt)}`}
      {inChannel(publication)}
      {publication.message_url !== null && (
        <>
          {' · '}
          <a href={publication.message_url} target="_blank" rel="noreferrer">
            View the post
          </a>
        </>
      )}
    </p>
  );
}

function Scheduled({ publication }: { readonly publication: Publication }): ReactNode {
  return (
    <p className={styles.summary}>
      {publication.scheduled_at === null
        ? 'Scheduled'
        : `Scheduled for ${formatDateTime(publication.scheduled_at)}`}
      {inChannel(publication)}
      {publication.silent ? ', silently' : ''}
    </p>
  );
}

function Missed({ publication }: { readonly publication: Publication }): ReactNode {
  return (
    <div className={styles.missed} role="alert" data-selectable>
      <strong>The scheduled post was not sent.</strong>
      {publication.error !== null && <span>{publication.error}</span>}
      <span>Publish it now or choose another time.</span>
    </div>
  );
}

const SUMMARIES: Partial<
  Record<Review['status'], (props: { readonly publication: Publication }) => ReactNode>
> = { published: Published, scheduled: Scheduled, missed: Missed };

/** Where and when the review's post was or will be sent. */
export function PublicationSummary({ review }: { readonly review: Review }): ReactNode {
  const Summary = SUMMARIES[review.status];
  return Summary === undefined || review.publication === null ? null : (
    <Summary publication={review.publication} />
  );
}
