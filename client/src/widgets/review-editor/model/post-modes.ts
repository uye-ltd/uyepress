import type { PostMode, Review } from '@/entities/review';

/** Post formats Telegram offers, with the limit each one carries. */
export const POST_MODES = [
  {
    value: 'caption',
    label: 'Photo + caption',
    description: 'Cover photo with a caption up to 1024 characters',
  },
  {
    value: 'text',
    label: 'Text',
    description: 'Text up to 4096 characters with the cover as a link preview',
  },
] as const satisfies readonly { value: PostMode; label: string; description: string }[];

/**
 * Whether the post format is fixed: Telegram cannot change it once the post is sent. A format
 * that differs from the sent one (the page was stale when it was toggled) stays changeable.
 */
export function isPostModeLocked(review: Review, mode: PostMode): boolean {
  return review.status === 'published' && mode === review.publication?.mode;
}
