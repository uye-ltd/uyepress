import type { Dossier } from '@/shared/api';

const discogs = (path: string) => ({ source: 'discogs', url: `https://www.discogs.com/${path}` });
const musicbrainz = (path: string) => ({
  source: 'musicbrainz',
  url: `https://musicbrainz.org/${path}`,
});
const bandcamp = { source: 'bandcamp', url: 'https://danielcrommie.bandcamp.com/album/animosity' };
const lastfm = { source: 'lastfm', url: 'https://www.last.fm/music/Daniel+Crommie/Animosity' };

/** Dossier of a record, shaped like deadwax output, with the given artist and title. */
export function createDossierFixture(artist: string, title: string, generatedAt: string): Dossier {
  return {
    generated_at: generatedAt,
    query: { kind: 'album', artist, title },
    identity: {
      kind: 'album',
      artist: { value: artist, sources: [discogs('artist/1'), musicbrainz('artist/1'), bandcamp] },
      title: {
        value: title,
        sources: [discogs('master/1'), musicbrainz('release-group/1'), bandcamp],
      },
      date: { value: '2023-10-13', sources: [musicbrainz('release/1'), bandcamp] },
      labels: [
        { name: 'Cold Spring', catalog_number: 'CSR321CD', sources: [discogs('label/1')] },
        { name: 'Self-released', catalog_number: null, sources: [bandcamp] },
      ],
      discrepancies: [
        {
          field: 'date',
          values: [
            { value: '2023-10-13', sources: [musicbrainz('release/1')] },
            { value: '2023', sources: [discogs('release/1')] },
          ],
        },
      ],
      external_ids: [
        {
          kind: 'musicbrainz_release_group',
          value: '5f1d3b0e-0000-4000-8000-000000000001',
          sources: [musicbrainz('release-group/1')],
        },
        { kind: 'discogs_master', value: '3210987', sources: [discogs('master/1')] },
      ],
      version: { kind: 'original' },
    },
    tags: [
      {
        name: 'Dark Ambient',
        kind: 'genre',
        scope: 'release_group',
        weight: 1,
        sources: [discogs('master/1'), lastfm],
      },
      {
        name: 'Drone',
        kind: 'genre',
        scope: 'release_group',
        weight: 0.8,
        sources: [lastfm, bandcamp],
      },
      {
        name: 'Electronic',
        kind: 'genre',
        scope: 'release_group',
        weight: 0.6,
        sources: [discogs('master/1')],
      },
      {
        name: 'Space Ambient',
        kind: 'style',
        scope: 'release_group',
        weight: 0.7,
        sources: [discogs('master/1')],
      },
      {
        name: 'Dungeon Synth',
        kind: 'style',
        scope: 'release_group',
        weight: 0.4,
        sources: [bandcamp],
      },
      {
        name: 'Experimental',
        kind: 'secondary_genre',
        scope: 'release_group',
        weight: 0.5,
        sources: [lastfm],
      },
      { name: 'eerie', kind: 'mood', scope: 'release_group', weight: 0.3, sources: [lastfm] },
    ],
    texts: [
      {
        kind: 'review',
        scope: 'release_group',
        publication: 'Heathen Harvest',
        title: `${artist} – ${title}`,
        author: 'J. Doe',
        date: '2023-11-02',
        rating: { text: '8/10', value: 8, scale: 10 },
        body: `${title} drifts between slow analog drones and sudden bursts of feedback. `
          .repeat(12)
          .trim(),
        sources: [{ source: 'heathenharvest', url: 'https://heathenharvest.org/review' }],
      },
      {
        kind: 'shop',
        scope: 'release',
        publication: 'Bandcamp',
        body: 'Limited CD edition of 300 copies in a six-panel digipak.',
        sources: [bandcamp],
      },
      {
        kind: 'wiki',
        scope: 'artist',
        title: artist,
        body: `${artist} is an American composer of experimental electronic music.`,
        sources: [{ source: 'wikipedia', url: 'https://en.wikipedia.org/wiki/Example' }],
      },
    ],
    credits: [
      {
        name: artist,
        role: 'Synthesizer',
        detail: 'all tracks',
        scope: 'release',
        sources: [discogs('release/1')],
      },
      {
        name: 'James Plotkin',
        role: 'Mastered By',
        scope: 'release',
        sources: [discogs('release/1')],
      },
    ],
    metrics: [
      { kind: 'listeners', value: 12_345, scope: 'release_group', sources: [lastfm] },
      {
        kind: 'user_score',
        value: 4.1,
        scale: 5,
        scope: 'release',
        sources: [discogs('release/1')],
      },
    ],
    relations: [
      {
        kind: 'similar',
        scope: 'artist',
        target: { name: 'Lustmord', type: 'artist', url: 'https://www.last.fm/music/Lustmord' },
        sources: [lastfm],
      },
      {
        kind: 'label_release',
        scope: 'label',
        target: { name: 'Black Static', artist: 'Raison d’Être', type: 'release', date: '2022' },
        sources: [discogs('label/1')],
      },
    ],
    review_links: [
      {
        publication: 'The Quietus',
        url: 'https://thequietus.com/review',
        sources: [{ source: 'aoty' }],
      },
    ],
    links: [
      { service: 'bandcamp', target: 'album', url: bandcamp.url, sources: [bandcamp] },
      {
        service: 'spotify',
        target: 'album',
        url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy',
        sources: [{ source: 'spotify' }],
      },
      {
        service: 'apple',
        target: 'album',
        url: 'https://music.apple.com/album/1',
        sources: [{ source: 'itunes' }],
      },
    ],
    artwork: [],
    errors: [
      {
        source: 'rateyourmusic',
        kind: 'blocked',
        reason: 'Cloudflare challenge',
        url: 'https://rateyourmusic.com/',
      },
      { source: 'yandex', kind: 'no_match', reason: 'No album matched the query' },
    ],
  };
}
