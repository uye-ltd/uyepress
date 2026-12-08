import { describeProblem, PublishError } from '@/entities/review';
import type { PublishFailure } from '@/entities/review';
import { getErrorMessage } from '@/shared/api';

/** What to tell the author about a failed publishing action. */
export interface PublishErrorMessage {
  readonly title: string;
  readonly description: string;
}

const MESSAGES: Record<
  PublishFailure,
  (error: PublishError, action: string) => PublishErrorMessage
> = {
  not_configured: () => ({
    title: 'Telegram is not configured',
    description:
      'Set UYEPRESS_TELEGRAM__BOT_TOKEN in the server environment and restart the server.',
  }),
  channel_access: (error) => ({
    title: 'The bot cannot post to this channel',
    description: `${error.message} Make the bot an administrator with the Post messages right, then check the channel in Settings.`,
  }),
  rate_limited: (error) => ({
    title: 'Telegram asks to wait',
    description:
      error.retryAfter === undefined
        ? 'Try again in a minute.'
        : `Try again in ${String(error.retryAfter)} seconds.`,
  }),
  blocked: (error) => ({
    title: 'The post is not ready',
    description:
      error.problems.length === 0
        ? error.message
        : error.problems.map((problem) => describeProblem(problem)).join(' '),
  }),
  telegram: (error) => ({ title: 'Telegram failed', description: error.message }),
  conflict: (error, action) => ({ title: `Could not ${action}`, description: error.message }),
  other: (error, action) => ({ title: `Could not ${action}`, description: error.message }),
};

/** The message when pending edits could not be saved, so nothing was sent. */
export const NOT_SAVED: PublishErrorMessage = {
  title: 'Could not save the latest changes',
  description: 'Nothing was sent. Check the save status and try again.',
};

/** Explains a publishing failure and what the author can do about it. */
export function describePublishError(error: unknown, action: string): PublishErrorMessage {
  return error instanceof PublishError
    ? MESSAGES[error.reason](error, action)
    : { title: `Could not ${action}`, description: getErrorMessage(error) };
}
