import type { ReactNode } from 'react';

import { Badge } from '@/shared/ui';
import type { BadgeTone } from '@/shared/ui';

import type { ReviewStatus } from '../model/review';
import { STATUS_LABELS } from '../model/status-labels';

const tones: Record<ReviewStatus, BadgeTone> = {
  draft: 'neutral',
  scheduled: 'info',
  published: 'success',
  missed: 'danger',
};

/** Publication status of a review. */
export function ReviewStatusBadge({ status }: { readonly status: ReviewStatus }): ReactNode {
  return <Badge tone={tones[status]}>{STATUS_LABELS[status]}</Badge>;
}
