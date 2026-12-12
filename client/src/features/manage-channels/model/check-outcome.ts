import type { ChannelCheck } from '@/entities/channel';

/** Result of checking a channel: the bot's rights, or why the check failed. */
export type CheckOutcome = ChannelCheck | { readonly error: string };
