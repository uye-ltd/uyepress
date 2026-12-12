import type {
  Channel,
  ChannelCheck,
  CreateChannel,
  PostProblem,
  Publication,
  RenderedPost,
  RenderRequest,
  Review,
  UpdateChannel,
} from '@/shared/api';

import { renderPostMock } from './render-post';
import type { ReviewsDb } from './reviews-db';

/** A failure the handlers answer with a problem response. */
export interface MockFailure {
  readonly status: number;
  /** Problem type without the `urn:uyepress:problem:` prefix; omitted for `about:blank`. */
  readonly type?: string;
  readonly detail: string;
  readonly errors?: readonly PostProblem[];
  readonly retryAfter?: number;
}

type Result<T> = T | { readonly failure: MockFailure };

/** Channels, rendering, and publishing on top of the mock reviews. */
export interface PublishingDb {
  channels(): Channel[];
  createChannel(input: CreateChannel): Result<Channel>;
  updateChannel(id: string, changes: UpdateChannel): Result<Channel>;
  removeChannel(id: string): boolean;
  checkChannel(id: string): Result<ChannelCheck>;
  preview(request: RenderRequest): Result<RenderedPost>;
  render(reviewId: string): Result<RenderedPost>;
  publish(reviewId: string, channelId: string, silent: boolean): Result<Review>;
  schedule(reviewId: string, channelId: string, at: string, silent: boolean): Result<Review>;
  unschedule(reviewId: string): Result<Review>;
  testSend(reviewId: string, channelId: string): Result<Publication>;
  updatePost(reviewId: string): Result<Review>;
  reset(): void;
}

export interface PublishingDbOptions {
  /** Whether a bot token is set; without one, sending and checks answer 503. */
  readonly telegramConfigured?: boolean;
  readonly channels?: readonly CreateChannel[];
  readonly now?: () => number;
}

const USERNAME_CHAT = /^@[A-Za-z][A-Za-z0-9_]{3,31}$/;
const NUMERIC_CHAT = /^-?\d{1,20}$/;

const fail = (failure: MockFailure): { failure: MockFailure } => ({ failure });
const notFound = (detail: string) => fail({ status: 404, detail });
const conflict = (detail: string) => fail({ status: 409, detail });
const invalid = (detail: string) => fail({ status: 422, detail });

/** Base URL of the public site in rendered posts, as `UYEPRESS_PUBLIC_BASE_URL` sets it. */
const SITE_BASE_URL = 'https://press.uye.rocks';

function siteUrl(review: Review): string | null {
  return review.slug === undefined || review.slug === null
    ? null
    : `${SITE_BASE_URL}/reviews/${review.slug}`;
}

/** Whether a mock result is a failure. */
export function isFailure<T extends object>(
  result: Result<T>,
): result is { readonly failure: MockFailure } {
  return 'failure' in result;
}

function messageUrl(chatId: string, messageId: number): string | null {
  if (chatId.startsWith('@')) {
    return `https://t.me/${chatId.slice(1)}/${String(messageId)}`;
  }
  return chatId.startsWith('-100')
    ? `https://t.me/c/${chatId.slice(4)}/${String(messageId)}`
    : null;
}

function applyChannelChanges(channel: Channel, changes: UpdateChannel): Channel {
  return {
    ...channel,
    title: changes.title?.trim() ?? channel.title,
    chat_id: changes.chat_id?.trim() ?? channel.chat_id,
    is_test: changes.is_test ?? channel.is_test,
    position: changes.position ?? channel.position,
  };
}

/**
 * Creates the mock channels and publishing state. Chats whose ID contains `forbidden` refuse the
 * bot (409), `flood` asks to retry in 30 seconds (429), and `noadmin` fails the rights check.
 */
export function createPublishingDb(
  reviews: ReviewsDb,
  { telegramConfigured = true, channels: seed = [], now = Date.now }: PublishingDbOptions = {},
): PublishingDb {
  let channels: Channel[] = [];
  let nextMessageId = 100;
  const iso = (): string => new Date(now()).toISOString();

  const notConfigured = () =>
    fail({
      status: 503,
      type: 'telegram-not-configured',
      detail: 'Telegram is not configured: set UYEPRESS_TELEGRAM__BOT_TOKEN',
    });

  const validChannel = (title: string, chatId: string): MockFailure | undefined => {
    if (title.trim() === '') {
      return { status: 422, detail: 'The channel title must not be blank' };
    }
    if (!USERNAME_CHAT.test(chatId.trim()) && !NUMERIC_CHAT.test(chatId.trim())) {
      return {
        status: 422,
        detail:
          'The chat ID must be a numeric chat ID such as -1001234567890 or a public @username',
      };
    }
    return undefined;
  };

  const createChannel = (input: CreateChannel): Result<Channel> => {
    const failure = validChannel(input.title, input.chat_id);
    if (failure !== undefined) {
      return fail(failure);
    }
    const channel: Channel = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      chat_id: input.chat_id.trim(),
      is_test: input.is_test ?? false,
      position: input.position ?? Math.max(-1, ...channels.map((item) => item.position)) + 1,
      created_at: iso(),
    };
    channels = [...channels, channel];
    return channel;
  };

  const load = (): void => {
    channels = [];
    for (const input of seed) {
      createChannel(input);
    }
  };
  load();

  const sorted = (): Channel[] =>
    [...channels].sort(
      (a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at),
    );

  const postOf = (review: Review): RenderedPost =>
    renderPostMock(
      review.body,
      review.tech,
      review.post_mode,
      review.cover_id === null ? null : (reviews.findCover(review.cover_id) ?? null),
      siteUrl(review),
    );

  /** Checks everything a send needs; returns the channel or why it cannot be sent. */
  const prepare = (review: Review, channelId: string): Result<Channel> => {
    const channel = channels.find((item) => item.id === channelId);
    if (channel === undefined) {
      return notFound(`Channel ${channelId} was not found`);
    }
    const problems = postOf(review).problems;
    if (problems.length > 0) {
      return fail({
        status: 422,
        type: 'post-not-publishable',
        detail: 'The post cannot be published as it is',
        errors: problems,
      });
    }
    return channel;
  };

  /** Simulates the Bot API call; returns the new message ID or a Telegram failure. */
  const send = (channel: Channel): Result<{ messageId: number }> => {
    if (channel.chat_id.includes('forbidden')) {
      return fail({
        status: 409,
        type: 'channel-access',
        detail: 'Telegram refused: the bot is not a member of the channel chat',
      });
    }
    if (channel.chat_id.includes('flood')) {
      return fail({
        status: 429,
        type: 'telegram-rate-limited',
        detail: 'Telegram flood control: retry in 30 seconds',
        retryAfter: 30,
      });
    }
    return { messageId: nextMessageId++ };
  };

  const publication = (review: Review, channel: Channel, fields: Partial<Publication>) =>
    ({
      id: crypto.randomUUID(),
      kind: 'channel',
      mode: review.post_mode,
      channel_id: channel.id,
      channel_title: channel.title,
      chat_id: channel.chat_id,
      silent: false,
      message_id: null,
      message_url: null,
      scheduled_at: null,
      published_at: null,
      edited_at: null,
      error: null,
      ...fields,
    }) as Publication;

  const withReview = <T>(id: string, action: (review: Review) => Result<T>): Result<T> => {
    const review = reviews.find(id);
    return review === undefined ? notFound('Review not found') : action(review);
  };

  const save = (review: Review): Review => {
    reviews.replace(review);
    return review;
  };

  return {
    channels: sorted,
    createChannel,
    updateChannel: (id, changes) => {
      const channel = channels.find((item) => item.id === id);
      if (channel === undefined) {
        return notFound(`Channel ${id} was not found`);
      }
      const next = applyChannelChanges(channel, changes);
      const failure = validChannel(next.title, next.chat_id);
      if (failure !== undefined) {
        return fail(failure);
      }
      channels = channels.map((item) => (item.id === id ? next : item));
      return next;
    },
    removeChannel: (id) => {
      const before = channels.length;
      channels = channels.filter((item) => item.id !== id);
      return channels.length < before;
    },
    checkChannel: (id) => {
      const channel = channels.find((item) => item.id === id);
      if (channel === undefined) {
        return notFound(`Channel ${id} was not found`);
      }
      if (!telegramConfigured) {
        return notConfigured();
      }
      if (channel.chat_id.includes('forbidden')) {
        return {
          ok: false,
          title: null,
          username: null,
          chat_type: null,
          problems: [{ code: 'chat_unavailable', message: 'Telegram refused: chat not found' }],
        };
      }
      const cannotPost = channel.chat_id.includes('noadmin');
      return {
        ok: !cannotPost,
        title: channel.title,
        username: channel.chat_id.startsWith('@') ? channel.chat_id.slice(1) : null,
        chat_type: 'channel',
        problems: cannotPost
          ? [
              {
                code: 'cannot_post',
                message:
                  'The bot is member in this channel; make it an administrator with the Post messages right',
              },
            ]
          : [],
      };
    },
    preview: (request) => {
      const cover =
        request.cover_id === undefined || request.cover_id === null
          ? null
          : reviews.findCover(request.cover_id);
      if (cover === undefined) {
        return notFound('Cover not found');
      }
      const review =
        request.review_id === undefined || request.review_id === null
          ? undefined
          : reviews.find(request.review_id);
      return renderPostMock(
        request.body,
        request.tech,
        request.post_mode,
        cover,
        review === undefined ? null : siteUrl(review),
      );
    },
    render: (reviewId) => withReview(reviewId, postOf),
    publish: (reviewId, channelId, silent) =>
      withReview(reviewId, (review) => {
        if (!telegramConfigured) {
          return notConfigured();
        }
        if (review.status === 'published') {
          return conflict('The review is already published; update the post instead');
        }
        const channel = prepare(review, channelId);
        if (isFailure(channel)) {
          return channel;
        }
        const sent = send(channel);
        if (isFailure(sent)) {
          return sent;
        }
        return save({
          ...review,
          status: 'published',
          publication: publication(review, channel, {
            silent,
            message_id: sent.messageId,
            message_url: messageUrl(channel.chat_id, sent.messageId),
            published_at: iso(),
          }),
        });
      }),
    schedule: (reviewId, channelId, at, silent) =>
      withReview(reviewId, (review) => {
        if (!telegramConfigured) {
          return notConfigured();
        }
        if (!/(Z|[+-]\d\d:\d\d)$/.test(at)) {
          return invalid('The scheduled time must include a time zone');
        }
        if (Date.parse(at) <= now()) {
          return invalid('The scheduled time must be in the future');
        }
        if (review.status === 'published') {
          return conflict('The review is already published');
        }
        const channel = prepare(review, channelId);
        if (isFailure(channel)) {
          return channel;
        }
        return save({
          ...review,
          status: 'scheduled',
          publication: publication(review, channel, { silent, scheduled_at: at }),
        });
      }),
    unschedule: (reviewId) =>
      withReview(reviewId, (review) => {
        if (review.status !== 'scheduled' && review.status !== 'missed') {
          return conflict('The review is not scheduled');
        }
        return save({ ...review, status: 'draft', publication: null });
      }),
    testSend: (reviewId, channelId) =>
      withReview(reviewId, (review) => {
        if (!telegramConfigured) {
          return notConfigured();
        }
        const channel = prepare(review, channelId);
        if (isFailure(channel)) {
          return channel;
        }
        const sent = send(channel);
        if (isFailure(sent)) {
          return sent;
        }
        return publication(review, channel, {
          kind: 'test',
          message_id: sent.messageId,
          message_url: messageUrl(channel.chat_id, sent.messageId),
          published_at: iso(),
        });
      }),
    updatePost: (reviewId) =>
      withReview(reviewId, (review) => {
        if (!telegramConfigured) {
          return notConfigured();
        }
        const current = review.publication;
        if (review.status !== 'published' || current === null) {
          return conflict('The review is not published');
        }
        if (current.mode !== review.post_mode) {
          return conflict(
            `The post was published as ${current.mode}; switch the post mode back to update it`,
          );
        }
        const channel = prepare(review, current.channel_id ?? '');
        if (isFailure(channel)) {
          return channel;
        }
        return save({ ...review, publication: { ...current, edited_at: iso() } });
      }),
    reset: load,
  };
}
