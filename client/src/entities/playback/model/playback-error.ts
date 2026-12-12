import { getErrorMessage } from '@/shared/api';

/** Playback failure whose message can be shown to the user. */
export class PlaybackError extends Error {
  override readonly name = 'PlaybackError';
}

/** Describes why playback failed in words that can be shown to the user. */
export function getPlaybackErrorMessage(error: unknown): string {
  return error instanceof PlaybackError ? error.message : getErrorMessage(error);
}
