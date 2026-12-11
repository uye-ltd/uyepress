import type { LinkService, TechField, TechPart } from '@/entities/review';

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
