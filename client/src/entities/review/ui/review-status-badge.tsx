import type { ReactNode } from 'react';

import { Badge } from '@/shared/ui';

import type { ReviewStatus } from '../model/review';
import { STATUS_LABELS } from '../model/status-labels';

/** Publication status of a review, in highlight yellow. */
export function ReviewStatusBadge({ status }: { readonly status: ReviewStatus }): ReactNode {
  return <Badge tone="highlight">{STATUS_LABELS[status]}</Badge>;
}
