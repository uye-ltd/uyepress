import { describeProblem } from '@/entities/review';
import type { RenderedPost } from '@/entities/review';

/** Whether the post cannot be sent now: it is not rendered yet or has problems. */
export function isBlocked(post: RenderedPost | undefined): boolean {
  return post === undefined || post.problems.length > 0;
}

/** The post's problems that block sending, or `undefined` when there are none or no render yet. */
export function blockedReason(post: RenderedPost | undefined): string | undefined {
  if (post === undefined || post.problems.length === 0) {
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
