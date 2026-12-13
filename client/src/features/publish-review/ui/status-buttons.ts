import type { ReactNode } from 'react';

import type { Review } from '@/entities/review';

import { DraftButtons } from './draft-buttons';
import { PendingButtons } from './pending-buttons';
import { PublishedButtons } from './published-buttons';
import type { StatusButtonsProps } from './status-buttons-props';

/** Archive cards are read-only in the admin and never sent to Telegram. */
function ArchiveButtons(): ReactNode {
  return null;
}

/** The button group that fits each review status. */
export const STATUS_BUTTONS: Record<Review['status'], (props: StatusButtonsProps) => ReactNode> = {
  draft: DraftButtons,
  scheduled: PendingButtons,
  missed: PendingButtons,
  published: PublishedButtons,
  archive: ArchiveButtons,
};
