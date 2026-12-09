import type { Review } from '@/entities/review';

import type { PublishDialogs } from '../model/use-publish-dialogs';
import type { SendActions } from '../model/use-send-actions';

/** Props shared by the button groups of every review status. */
export interface StatusButtonsProps {
  readonly review: Review;
  readonly send: SendActions;
  /** Props of buttons that send the post: disabled and described while it is blocked. */
  readonly sendable: { readonly disabled: boolean; readonly 'aria-describedby'?: string };
  readonly changed: boolean;
  readonly open: PublishDialogs['open'];
  readonly report: PublishDialogs['report'];
}
