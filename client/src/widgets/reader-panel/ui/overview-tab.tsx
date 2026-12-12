import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { FactList, FactRow, IdentityFacts } from '@/entities/dossier';
import type { PublicDossier } from '@/entities/dossier';
import { albumQueries, useAlbumRepository } from '@/entities/playback';
import type { PublishedReview } from '@/entities/published-review';

/** Names of the heaviest genre tags. */
const GENRES = 4;

/** Identity of the record with its genres and number of tracks; no disagreements or IDs. */
export function OverviewTab({
  review,
  dossier,
}: {
  readonly review: PublishedReview;
  readonly dossier: PublicDossier;
}): ReactNode {
  const album = review.albums[0];
  const tracks = useQuery({
    ...albumQueries.tracks(useAlbumRepository(), album?.url ?? ''),
    enabled: album !== undefined,
  });
  const genres = (dossier.tags ?? [])
    .filter((tag) => tag.kind === 'genre')
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))
    .slice(0, GENRES)
    .map((tag) => tag.name);
  return (
    <FactList>
      <IdentityFacts identity={dossier.identity} />
      {genres.length > 0 && <FactRow label="Genres">{genres.join(', ')}</FactRow>}
      {tracks.data !== undefined && (
        <FactRow label="Tracks">{String(tracks.data.tracks.length)}</FactRow>
      )}
    </FactList>
  );
}
