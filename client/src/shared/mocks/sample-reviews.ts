import type { SeedReview } from './reviews-db';

const published = (
  artist: string,
  album: string,
  at: string,
  fields: { year: number; label: string; tags: readonly string[]; body: readonly string[] },
): SeedReview => ({ artist, album, published: { at: `${at}T09:00:00Z`, ...fields } });

/** Reviews of the browser mocks: two drafts to edit and published ones to read. */
export const SAMPLE_REVIEWS: readonly SeedReview[] = [
  { artist: 'Daniel Crommie', album: 'Animosity', done: true },
  { artist: 'Lustmord', album: 'Dark Matter', done: true },
  published('GB', 'Herzsprung', '2026-12-10', {
    year: 2026,
    label: 'AD 93',
    tags: ['electronic', 'rock', 'experimental', 'ambient'],
    body: [
      'A cold, almost documentary record: the guitar works as a signal rather than a melody. The rhythm holds on rustle and short hits, with plenty of air between them.',
      'Best heard whole and quietly; then the last track sounds less like a climax than a long breath out.',
    ],
  }),
  published('VA', 'ALWAYS + FOREVER', '2026-12-04', {
    year: 2023,
    label: 'do you have peace?',
    tags: ['ambient', 'electronic'],
    body: [
      'A compilation that plays like one long morning. Tracks by different people flow into each other without seams: pads, field recordings, rare voices.',
    ],
  }),
  published('Soar', 'Soar', '2026-11-28', {
    year: 2025,
    label: 'Efficient Space',
    tags: ['folk', 'ambient'],
    body: [
      'Warm, slightly faded folk: acoustic guitar, organ, and a voice recorded as if in the next room.',
    ],
  }),
  published('Mira Vant', 'Glass Weather', '2026-11-20', {
    year: 2019,
    label: 'AD 93',
    tags: ['techno', 'experimental'],
    body: [
      'Techno without a straight kick: the rhythm is built from cracking glass and a low hum.',
    ],
  }),
  published('GB', 'Kammerton', '2026-11-11', {
    year: 2022,
    label: 'AD 93',
    tags: ['electronic', 'experimental'],
    body: [
      'An earlier and quieter work: a tuning fork as the only instrument, room tone around it.',
    ],
  }),
  published('Okra Tape', 'Night Bus Dub', '2026-11-02', {
    year: 2025,
    label: 'Echo Yard',
    tags: ['dub', 'electronic', 'experimental', 'ambient'],
    body: [
      'Dub for the night bus: the echo stretches over a whole block, the bass soft and patient.',
    ],
  }),
  published('Nadia Osei Quartet', 'Harbour Lights', '2026-10-09', {
    year: 2021,
    label: 'Blue Pier',
    tags: ['jazz'],
    body: [
      'The quartet plays as if in no hurry: long solos, a soft double bass, a piano that yields.',
    ],
  }),
  published('Static Choir Union', 'Half Signal', '2026-09-14', {
    year: 2008,
    label: 'Rough Grain',
    tags: ['post_punk', 'rock'],
    body: [
      'Post-punk with a choir instead of a singer: eight voices shout one line, and it moves.',
    ],
  }),
  published('Kollektiv Raum', 'Betonfeld', '2026-08-28', {
    year: 1998,
    label: 'Raumklang',
    tags: ['techno'],
    body: ['Concrete techno of the late nineties: dry, heavy, and without a single spare detail.'],
  }),
];
