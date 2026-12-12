import type { AlbumService } from '@/entities/playback';
import type { TechPart } from '@/entities/review';

/** Album URLs of a review by service. */
export type AlbumLinks = Readonly<Partial<Record<AlbumService, string>>>;

/** Services by priority: the first one with a link is shown. */
export const SERVICES: readonly AlbumService[] = ['spotify', 'bandcamp'];

export const SERVICE_NAMES: Readonly<Record<AlbumService, string>> = {
  spotify: 'Spotify',
  bandcamp: 'Bandcamp',
};

// The server accepts the same URLs; see `parse_album_url`.
const ALBUM_PATHS: Readonly<Record<AlbumService, readonly [host: RegExp, path: RegExp]>> = {
  spotify: [
    /^open\.spotify\.com$/,
    /^(?:\/intl-[a-z]{2,3}(?:-[a-z]{2})?)?(\/album\/[0-9A-Za-z]{22})\/?$/,
  ],
  bandcamp: [/^[a-z0-9][a-z0-9-]*\.bandcamp\.com$/, /^(\/album\/[\w%-]+)\/?$/],
};

/** Returns the canonical URL of an album page, or undefined for any other text. */
export function parseAlbumUrl(service: AlbumService, text: string): string | undefined {
  const url = URL.parse(text.trim());
  if (url?.protocol !== 'https:' || url.port !== '' || url.username !== '') {
    return undefined;
  }
  const [host, path] = ALBUM_PATHS[service];
  const album = path.exec(url.pathname)?.[1];
  return album !== undefined && host.test(url.hostname)
    ? `https://${url.hostname}${album}`
    : undefined;
}

/** Finds the album links of a tech part; a link hidden from the post counts too. */
export function findAlbumLinks(tech: TechPart): AlbumLinks {
  const links: Partial<Record<AlbumService, string>> = {};
  for (const service of SERVICES) {
    const text = tech.links.find((slot) => slot.service === service)?.url ?? '';
    const url = parseAlbumUrl(service, text);
    if (url !== undefined) {
      links[service] = url;
    }
  }
  return links;
}
