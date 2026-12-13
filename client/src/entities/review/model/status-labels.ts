import type { ReviewStatus } from './review';

/** Display name of each review status. */
export const STATUS_LABELS: Record<ReviewStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  missed: 'Missed',
  archive: 'Archive',
};
