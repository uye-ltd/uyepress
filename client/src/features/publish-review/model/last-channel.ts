import type { Channel } from '@/entities/channel';

/** Which picker the remembered channel belongs to. */
export type ChannelPurpose = 'publish' | 'test';

const storageKey = (purpose: ChannelPurpose): string => `uyepress:last-channel:${purpose}`;

function read(purpose: ChannelPurpose): string | null {
  try {
    return localStorage.getItem(storageKey(purpose));
  } catch {
    return null;
  }
}

/** Remembers the channel last used for publishing or test sends. */
export function rememberChannel(purpose: ChannelPurpose, channelId: string): void {
  try {
    localStorage.setItem(storageKey(purpose), channelId);
  } catch {
    // Storage may be unavailable (private mode); the picker then starts from the first channel.
  }
}

/**
 * Orders channels for a picker and chooses the initial one: the last used, else the first
 * matching the purpose. Real channels come first when publishing, test channels for test sends.
 */
export function pickChannels(
  channels: readonly Channel[],
  purpose: ChannelPurpose,
  preferredId?: string | null,
): { readonly options: Channel[]; readonly initialId: string | undefined } {
  const wantTest = purpose === 'test';
  const options = [...channels].sort(
    (a, b) =>
      Number(a.is_test !== wantTest) - Number(b.is_test !== wantTest) || a.position - b.position,
  );
  const ids = new Set(options.map((channel) => channel.id));
  const initialId = [preferredId, read(purpose), options[0]?.id].find(
    (id): id is string => typeof id === 'string' && ids.has(id),
  );
  return { options, initialId };
}
