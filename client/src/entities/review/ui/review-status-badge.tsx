import type { ReactNode } from 'react';

import { Badge } from '@/shared/ui';
import type { BadgeTone } from '@/shared/ui';

import type { ReviewStatus } from '../model/review';

const tones: Record<ReviewStatus, BadgeTone> = {
  draft: 'neutral',
  scheduled: 'info',
  published: 'success',
  missed: 'danger',
};

const labels: Record<ReviewStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Published',
  missed: 'Missed',
};

/** Publication status of a review. */
export function ReviewStatusBadge({ status }: { readonly status: ReviewStatus }): ReactNode {
  return <Badge tone={tones[status]}>{labels[status]}</Badge>;
}
