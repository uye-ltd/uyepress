import type { LinkService, TechField, TechPart } from '@/entities/review';

import { MAX_YEAR, MIN_YEAR } from './limits';

/** Names of the streaming services of the link slots. */
export const SERVICE_LABELS: Record<LinkService, string> = {
  apple: 'Apple Music',
  spotify: 'Spotify',
  yandex: 'Yandex Music',
  youtube: 'YouTube',
  bandcamp: 'Bandcamp',
};

/** Whether a field differs from its dossier value, so it can be reset. */
export function differsFromAuto(tech: TechPart, auto: TechPart | null, field: TechField): boolean {
  if (auto === null) {
    return false;
  }
  return JSON.stringify(tech[field] ?? null) !== JSON.stringify(auto[field] ?? null);
}

/** Returns `tech` with one field restored to its dossier value. */
export function resetField(tech: TechPart, auto: TechPart, field: TechField): TechPart {
  return { ...tech, [field]: auto[field] };
}

/** Keeps the digits of a year input, at most four. */
export function sanitizeYearText(text: string): string {
  return text.replaceAll(/\D/g, '').slice(0, 4);
}

/** Message for a year text that is neither empty nor a year the server accepts. */
export function validateYear(text: string): string | undefined {
  if (text === '') {
    return undefined;
  }
  const year = Number(text);
  return /^\d{4}$/.test(text) && year >= MIN_YEAR && year <= MAX_YEAR
    ? undefined
    : `Enter a year from ${String(MIN_YEAR)} to ${String(MAX_YEAR)}`;
}

/** Parses a year text that passed `validateYear`: empty for none. */
export function parseYear(text: string): number | null {
  return text === '' ? null : Number(text);
}
