import type { ExtraLink } from '@/entities/review';

import { SERVICE_LABELS } from './tech-fields';

export const MAX_EXTRA_LINKS = 10;
const MAX_SOURCE_NAME = 40;
const MAX_SOURCE_URL = 2048;

const CONTROL_CHARACTERS = /\p{Cc}/u;
// The server reads the host from the text after `//`, so `https:///x` must fail here as well.
const EXPLICIT_HOST = /^https?:\/\/[^/?#]/i;

/** Message for an invalid source name, or `undefined` when it is acceptable. */
export function validateSourceName(
  name: string,
  existing: readonly ExtraLink[],
): string | undefined {
  const trimmed = name.trim();
  if (trimmed === '') {
    return 'Enter a name';
  }
  if (trimmed.length > MAX_SOURCE_NAME) {
    return `Use at most ${String(MAX_SOURCE_NAME)} characters`;
  }
  if (CONTROL_CHARACTERS.test(trimmed)) {
    return 'Remove control characters and line breaks';
  }
  if (trimmed.includes('//')) {
    return 'The name must not contain //';
  }
  const key = trimmed.toLowerCase();
  const taken = [
    ...Object.entries(SERVICE_LABELS).flat(),
    ...existing.map((link) => link.name),
  ].some((used) => used.toLowerCase() === key);
  return taken ? 'This name is already used' : undefined;
}

/** Message for an invalid source URL, or `undefined` when it is an http(s) URL. */
export function validateSourceUrl(url: string): string | undefined {
  const trimmed = url.trim();
  if (trimmed === '') {
    return 'Enter a URL';
  }
  if (trimmed.length > MAX_SOURCE_URL) {
    return `Use at most ${String(MAX_SOURCE_URL)} characters`;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      EXPLICIT_HOST.test(trimmed) &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname !== ''
    ) {
      return undefined;
    }
  } catch {
    // falls through to the message below
  }
  return 'Enter a full http:// or https:// URL';
}

/** Returns `links` with a trimmed, enabled source appended; the caller validates first. */
export function appendSource(links: readonly ExtraLink[], name: string, url: string): ExtraLink[] {
  return [...links, { name: name.trim(), url: url.trim(), enabled: true }];
}
