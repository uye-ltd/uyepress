import type { AlbumSource, AlbumTracks } from '@/shared/api';

const SOURCES: readonly [AlbumSource, RegExp][] = [
  ['spotify', /^https:\/\/open\.spotify\.com\/album\/\w{22}$/],
  ['bandcamp', /^https:\/\/[a-z0-9-]+\.bandcamp\.com\/album\/[\w-]+$/],
];

const TRACKS: readonly (readonly [string, number])[] = [
  ['Seven-inch Horizon', 4],
  ['Animosity', 185],
  ['Unreleased Interlude', 62],
  ['A Field Recording with a Title Too Long for One Line of the Player', 412],
  ['Low Water', 247],
  ['Glass Buoys', 301],
  ['Second Watch', 228],
  ['Under the Keel', 355],
  ['Return Course', 274],
  ['Last Signal', 460],
];
const ARTISTS = ['Time Cow', 'Guest', 'Jonnine', 'Hermeneia & Zaumne'];
const UNPLAYABLE = 2;

/** Returns the sample album behind any Spotify or Bandcamp album URL. */
export function findAlbum(url: string): AlbumTracks | undefined {
  const service = SOURCES.find(([, pattern]) => pattern.test(url))?.[0];
  if (service === undefined) {
    return undefined;
  }
  const uri = (kind: string, id: string): string | null =>
    service === 'spotify' ? `spotify:${kind}:${id}` : null;
  return {
    service,
    url,
    uri: uri('album', url.slice(-22)),
    tracks: TRACKS.map(([title, duration], index) => ({
      id: String(index + 1),
      position: index + 1,
      title,
      duration_seconds: duration,
      playable: index !== UNPLAYABLE,
      uri: uri('track', String(index + 1)),
      artist: ARTISTS[index % ARTISTS.length] ?? null,
    })),
  };
}

const SAMPLE_RATE = 8000;

/** Returns a silent WAV of at most four seconds as a data URL. */
export function silence(seconds: number): string {
  const length = Math.round(SAMPLE_RATE * Math.min(seconds, 4));
  const bytes = new Uint8Array(44 + length).fill(128, 44);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string): void => {
    bytes.set(new TextEncoder().encode(value), offset);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + length, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  // Uncompressed mono, 8 bits per sample.
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, 'data');
  view.setUint32(40, length, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}
