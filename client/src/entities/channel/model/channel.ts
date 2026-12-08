import type {
  Channel as ChannelDto,
  ChannelCheck as ChannelCheckDto,
  ChannelProblem as ChannelProblemDto,
} from '@/shared/api';

/** A Telegram channel or chat posts are published to. */
export type Channel = Readonly<ChannelDto>;

/** Whether the bot can post to a channel, with what Telegram reports about it. */
export type ChannelCheck = Readonly<ChannelCheckDto>;

/** A reason the bot cannot post to a channel. */
export type ChannelProblem = Readonly<ChannelProblemDto>;

/** Fields of a new channel. */
export interface ChannelInput {
  readonly title: string;
  readonly chat_id: string;
  readonly is_test: boolean;
}

/** Partial update of a channel; omitted fields stay unchanged. */
export interface ChannelChanges {
  readonly title?: string;
  readonly chat_id?: string;
  readonly is_test?: boolean;
  readonly position?: number;
}

const USERNAME_CHAT = /^@[A-Za-z][A-Za-z0-9_]{3,31}$/;
const NUMERIC_CHAT = /^-?\d{1,20}$/;

/** What a chat ID may look like, for validation messages. */
export const CHAT_ID_RULE = 'a numeric chat ID such as -1001234567890 or a public @username';

/** Whether a value is a numeric chat ID or a public `@username`, as the server accepts. */
export function isChatId(value: string): boolean {
  const trimmed = value.trim();
  return USERNAME_CHAT.test(trimmed) || NUMERIC_CHAT.test(trimmed);
}

/** Raised when a channel does not exist. */
export class ChannelNotFoundError extends Error {
  override readonly name = 'ChannelNotFoundError';
  readonly channelId: string;

  constructor(channelId: string) {
    super(`Channel ${channelId} not found`);
    this.channelId = channelId;
  }
}

/** Raised when the server has no Telegram bot token, so it cannot reach Telegram. */
export class TelegramNotConfiguredError extends Error {
  override readonly name = 'TelegramNotConfiguredError';

  constructor() {
    super('Telegram is not configured');
  }
}
