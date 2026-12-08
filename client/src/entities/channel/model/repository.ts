import type { Channel, ChannelChanges, ChannelCheck, ChannelInput } from './channel';

/**
 * Port for channel storage. Implementations throw `ChannelNotFoundError` for missing channels and
 * `TelegramNotConfiguredError` when a check cannot reach Telegram.
 */
export interface ChannelRepository {
  /** Lists channels by position. */
  list(): Promise<Channel[]>;
  create(input: ChannelInput): Promise<Channel>;
  update(id: string, changes: ChannelChanges): Promise<Channel>;
  remove(id: string): Promise<void>;
  /** Asks Telegram whether the bot can post to the channel. */
  check(id: string): Promise<ChannelCheck>;
}
