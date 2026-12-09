import type { Cover } from '@/entities/cover';

const SOURCE_NAMES: Readonly<Record<string, string>> = {
  bandcamp: 'Bandcamp',
  caa: 'Cover Art Archive',
  discogs: 'Discogs',
  itunes: 'iTunes',
  lastfm: 'Last.fm',
  musicbrainz: 'MusicBrainz',
  spotify: 'Spotify',
  youtube: 'YouTube',
};

function capitalize(name: string): string {
  const key = name.trim().toLowerCase();
  return SOURCE_NAMES[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

/** Where a cover came from: "Upload", or its deadwax sources with proper capitalisation. */
export function coverSource(cover: Pick<Cover, 'origin' | 'source'>): string {
  if (cover.origin === 'upload') {
    return 'Upload';
  }
  const names = (cover.source ?? '').split(',').filter((name) => name.trim() !== '');
  return names.length === 0 ? 'Dossier' : names.map(capitalize).join(', ');
}

/** Pixel size as "1200 × 1200". */
export function coverResolution(cover: Pick<Cover, 'width' | 'height'>): string {
  return `${String(cover.width)} × ${String(cover.height)}`;
}

/** The original image format, or null for covers stored before it was recorded. */
export function coverFormat(cover: Pick<Cover, 'source_format'>): string | null {
  const format: unknown = cover.source_format;
  return typeof format === 'string' && format !== '' ? format : null;
}
