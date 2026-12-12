import type {
  PostEntity as PostEntityDto,
  PostProblem as PostProblemDto,
  ProblemCode,
  Publication as PublicationDto,
  RenderedPost as RenderedPostDto,
} from '@/shared/api';

import type { PostMode, Review, ReviewBody, TechPart } from './review';

export type { ProblemCode };

/** A Telegram message entity; offsets and lengths count UTF-16 code units. */
export type PostEntity = Readonly<PostEntityDto>;

/** A reason the post cannot be published as it is. */
export type PostProblem = Readonly<PostProblemDto>;

/** The post as Telegram receives it: text, entities, length, and what blocks publishing. */
export type RenderedPost = Readonly<RenderedPostDto>;

/** A channel post of a review: scheduled, missed, sent, or a test send. */
export type Publication = Readonly<PublicationDto>;

/** Unsaved values a post is rendered from. */
export interface PostDraft {
  readonly body: ReviewBody | null;
  readonly tech: TechPart;
  readonly post_mode: PostMode;
  readonly cover_id: string | null;
  /** The review being edited; the render then ends with the link to its public page. */
  readonly review_id?: string | null;
}

/** Where and how to publish a review. */
export interface PublishInput {
  readonly channelId: string;
  readonly silent: boolean;
}

/** A publication at a later time, as an ISO date-time with a time zone. */
export interface ScheduleInput extends PublishInput {
  readonly at: string;
}

/** Why publishing failed, as far as the author can act on it. */
export type PublishFailure =
  | 'not_configured'
  | 'channel_access'
  | 'rate_limited'
  | 'blocked'
  | 'telegram'
  | 'conflict'
  | 'other';

/** Raised when a publish, schedule, test send, or post update is refused or fails. */
export class PublishError extends Error {
  override readonly name = 'PublishError';
  readonly reason: PublishFailure;
  /** Render problems that block the post (`reason` is `blocked`). */
  readonly problems: readonly PostProblem[];
  /** Seconds Telegram asks to wait (`reason` is `rate_limited`). */
  readonly retryAfter: number | undefined;

  constructor(
    reason: PublishFailure,
    message: string,
    details: { problems?: readonly PostProblem[]; retryAfter?: number | undefined } = {},
  ) {
    super(message);
    this.reason = reason;
    this.problems = details.problems ?? [];
    this.retryAfter = details.retryAfter;
  }
}

/** When the channel post was last sent or edited. */
export function lastSentAt(publication: Publication): string | null {
  return publication.edited_at ?? publication.published_at;
}

/** Whether a published review was saved after its post was last sent or edited. */
export function hasUnpublishedChanges(review: Review): boolean {
  const sentAt = review.publication === null ? null : lastSentAt(review.publication);
  return (
    review.status === 'published' &&
    sentAt !== null &&
    Date.parse(review.updated_at) > Date.parse(sentAt)
  );
}
