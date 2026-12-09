import { describeProblem } from '@/entities/review';
import type { RenderedPost } from '@/entities/review';

/** Why the post cannot be sent now, or `undefined` when it can. */
export function blockedReason(post: RenderedPost | undefined): string | undefined {
  if (post === undefined) {
    return 'Waiting for the post preview.';
  }
  if (post.problems.length === 0) {
    return undefined;
  }
  return `Fix first: ${post.problems.map((problem) => describeProblem(problem, post)).join(' ')}`;
}

/** Props of buttons that send the post: disabled and described while it is blocked or busy. */
export function sendableProps(
  reason: string | undefined,
  busy: boolean,
  reasonId: string,
): { readonly disabled: boolean; readonly 'aria-describedby'?: string } {
  return {
    disabled: reason !== undefined || busy,
    ...(reason === undefined ? {} : { 'aria-describedby': reasonId }),
  };
}
