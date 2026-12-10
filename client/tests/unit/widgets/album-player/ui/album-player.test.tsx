import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Album } from '@/entities/playback';
import { useReviewRepository } from '@/entities/review';
import type { Review } from '@/entities/review';
import { useReviewDraft } from '@/features/autosave-review';
import { AlbumPlayer, AlbumPlayerProvider } from '@/widgets/album-player';
import { renderWithProviders } from '@tests/support';
import {
  BANDCAMP_URL,
  createFakeAlbumRepository,
  makeAlbum,
  SPOTIFY_URL,
} from '@tests/support/album';
import { createFakePlaybackAdapter } from '@tests/support/playback';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

function reviewWith(
  links: { spotify?: string; bandcamp?: string },
  overrides: Partial<Review> = {},
): Review {
  return makeReview({
    id: 'r1',
    tech: makeTech({
      links: Object.entries(links).map(([service, url]) => ({
        service: service as 'spotify' | 'bandcamp',
        url,
        enabled: false,
      })),
    }),
    ...overrides,
  });
}

/** Stands in for the tech part form. */
function LinkField({ review }: { readonly review: Review }) {
  const draft = useReviewDraft(review);
  return (
    <input
      aria-label="Links"
      onChange={(event) => {
        draft.setTech(reviewWith(JSON.parse(event.target.value) as object).tech);
      }}
    />
  );
}

function renderPlayer(
  reviews: readonly Review[],
  { withSpotify = false, albums }: { withSpotify?: boolean; albums?: readonly Album[] } = {},
) {
  const bandcamp = createFakePlaybackAdapter('bandcamp');
  const spotify = createFakePlaybackAdapter('spotify');
  const albumRepository = createFakeAlbumRepository(
    albums ?? [makeAlbum('bandcamp'), makeAlbum('spotify')],
  );
  const tracks = vi.spyOn(albumRepository, 'tracks');
  const tree = (id: string, shown = true) => (
    <AlbumPlayerProvider reviewId={id}>
      {shown && <AlbumPlayer />}
      {reviews[0] !== undefined && <LinkField review={reviews[0]} />}
    </AlbumPlayerProvider>
  );
  const view = renderWithProviders(tree('r1'), {
    reviewRepository: createFakeReviewRepository(reviews),
    albumRepository,
    playbackAdapters: withSpotify ? [bandcamp.adapter, spotify.adapter] : [bandcamp.adapter],
  });
  return {
    ...view,
    bandcamp,
    spotify,
    tracks,
    show: (id: string, shown?: boolean) => {
      view.rerender(tree(id, shown));
    },
  };
}

const button = (name: string | RegExp) => screen.findByRole('button', { name });
const row = async (title: string) =>
  within(await screen.findByRole('list', { name: 'Tracks' })).getByRole('button', {
    name: new RegExp(title),
  });
const pressPlay = async () => {
  // The button does nothing until the tracks load.
  await row('One');
  await userEvent.click(await button('Play'));
};
const both = { spotify: SPOTIFY_URL, bandcamp: BANDCAMP_URL };

describe('AlbumPlayer', () => {
  it('prefers Spotify, and says that it cannot play yet', async () => {
    const { tracks } = renderPlayer([reviewWith(both)]);

    expect(await button('Spotify')).toHaveAttribute('aria-pressed', 'true');
    expect(await screen.findByText('Spotify playback is not available yet')).toBeVisible();
    expect(await row('One')).toBeDisabled();
    expect(await button('Play')).toHaveAttribute('aria-disabled', 'true');
    expect(tracks.mock.calls).toEqual([[SPOTIFY_URL]]);
  });

  it('plays Spotify once it has an adapter', async () => {
    const { spotify } = renderPlayer([reviewWith(both)], { withSpotify: true });

    await pressPlay();

    expect(spotify.titles()).toEqual(['One']);
  });

  it('shows Bandcamp on request', async () => {
    const { bandcamp } = renderPlayer([reviewWith(both)]);

    await userEvent.click(await button('Bandcamp'));
    await screen.findByRole('slider');
    expect(await button('Bandcamp')).toHaveFocus();
    await userEvent.click(await row('Three'));

    expect(bandcamp.titles()).toEqual(['Three']);
  });

  it('names the only service and plays the clicked track', async () => {
    const { bandcamp } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);

    await userEvent.click(await row('Three'));

    expect(screen.getByText('Bandcamp')).toBeVisible();
    expect(screen.queryByRole('group', { name: 'Service' })).not.toBeInTheDocument();
    expect(await row('Three')).toHaveAttribute('aria-current', 'true');
    expect(await row('Two')).toBeDisabled();
    await userEvent.click(await row('Three'));
    expect(await button('Play')).toBeVisible();
    expect(bandcamp.titles()).toEqual(['Three']);
  });

  it('steps over an unplayable track and keeps the focus at the last one', async () => {
    const { bandcamp } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await pressPlay();
    const next = await button('Next track');

    await userEvent.click(next);
    await userEvent.click(await button('Previous track'));
    await userEvent.click(next);
    await userEvent.click(next);
    await userEvent.click(next);

    expect(bandcamp.titles()).toEqual(['One', 'Three', 'One', 'Three', 'Four']);
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
  });

  it('continues with the next track', async () => {
    const { bandcamp } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await pressPlay();
    bandcamp.last().context.onEnd();

    await waitFor(() => {
      expect(bandcamp.titles()).toEqual(['One', 'Three']);
    });
    expect(await row('Three')).toHaveAttribute('aria-current', 'true');
  });

  it('seeks with a labelled slider that says the time', async () => {
    const { bandcamp } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await pressPlay();
    const slider = await screen.findByRole('slider', { name: 'Seek' });
    expect(slider).toHaveAttribute('aria-valuetext', '0:00');

    fireEvent.change(slider, { target: { value: '65' } });

    expect(bandcamp.last().session.seek).toHaveBeenCalledWith(65);
    expect(slider).toHaveAttribute('aria-valuetext', '1:05');
  });

  it('keeps playing while its view is away', async () => {
    const { bandcamp, show } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await userEvent.click(await row('Three'));

    show('r1', false);
    expect(bandcamp.last().session.stop).not.toHaveBeenCalled();
    show('r1');

    expect(await button('Pause')).toBeVisible();
  });

  it('stops when the review changes, and a pending start stays silent', async () => {
    const other = reviewWith({ bandcamp: BANDCAMP_URL }, { id: 'r2' });
    const { bandcamp, show } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL }), other]);
    let release = (): void => undefined;
    await pressPlay();
    bandcamp.state.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await userEvent.click(await button('Next track'));
    expect(bandcamp.starts[0]?.session.stop).toHaveBeenCalled();

    show('r2');
    release();

    await waitFor(() => {
      expect(bandcamp.last().session.stop).toHaveBeenCalled();
    });
    expect(bandcamp.last().context.current()).toBe(false);
    expect(await button('Play')).toBeVisible();
  });

  it('stops when the page closes', async () => {
    const { bandcamp, unmount } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await pressPlay();
    unmount();

    expect(bandcamp.last().session.stop).toHaveBeenCalled();
  });

  it('follows link edits once they settle, without touching other playback', async () => {
    const { bandcamp, tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })]);
    await pressPlay();
    const edit = (links: object): void => {
      fireEvent.change(screen.getByLabelText('Links'), {
        target: { value: JSON.stringify(links) },
      });
    };

    edit({ bandcamp: BANDCAMP_URL, spotify: 'https://open.spotify.com/al' });
    edit(both);
    expect(await screen.findByRole('group', { name: 'Service' }, { timeout: 2000 })).toBeVisible();
    // Bandcamp plays, so Spotify does not take over.
    expect(await button('Bandcamp')).toHaveAttribute('aria-pressed', 'true');
    expect(await button('Pause')).toBeVisible();
    expect(bandcamp.last().session.stop).not.toHaveBeenCalled();
    expect(tracks.mock.calls).toEqual([[BANDCAMP_URL]]);

    edit({});
    expect(
      await screen.findByText('Add a Spotify or Bandcamp link to listen', {}, { timeout: 2000 }),
    ).toBeVisible();
    expect(bandcamp.last().session.stop).toHaveBeenCalled();
  });

  it('offers a retry and the other service when the tracks do not load', async () => {
    const { tracks } = renderPlayer([reviewWith(both)], { albums: [makeAlbum('bandcamp')] });

    expect(await screen.findByText('Could not load the tracks')).toBeVisible();
    await userEvent.click(await button('Try again'));
    expect(tracks).toHaveBeenCalledTimes(2);
    await userEvent.click(await button('Switch to Bandcamp'));

    expect(await row('One')).toBeEnabled();
    expect(screen.getByRole('region', { name: 'Album player' })).toHaveFocus();
  });

  it('explains a playback failure and plays again on request', async () => {
    const { spotify } = renderPlayer([reviewWith(both)], { withSpotify: true });
    await pressPlay();
    spotify.last().context.onError(new Error('x'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
    expect(await button('Switch to Bandcamp')).toBeVisible();
    await pressPlay();

    expect(spotify.titles()).toEqual(['One', 'One']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says when nothing can be played', async () => {
    const album = makeAlbum('bandcamp');
    renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
      albums: [
        {
          ...album,
          tracks: album.tracks.map((track) => ({ ...track, playable: false, duration_seconds: 0 })),
        },
      ],
    });

    expect(await screen.findByText('No track of this album can be played')).toBeVisible();
  });

  it('shows nothing until the review loads', () => {
    renderPlayer([]);

    expect(screen.queryByRole('region', { name: 'Album player' })).not.toBeInTheDocument();
  });

  it('renders nothing else as the track plays', async () => {
    const renders = vi.fn();
    function Sibling() {
      useReviewRepository();
      renders();
      return null;
    }
    const { adapter, last } = createFakePlaybackAdapter();
    const review = reviewWith({ bandcamp: BANDCAMP_URL });
    renderWithProviders(
      <AlbumPlayerProvider reviewId="r1">
        <AlbumPlayer />
        <Sibling />
      </AlbumPlayerProvider>,
      {
        reviewRepository: createFakeReviewRepository([review]),
        albumRepository: createFakeAlbumRepository([makeAlbum()]),
        playbackAdapters: [adapter],
      },
    );
    await pressPlay();
    const before = renders.mock.calls.length;
    last().context.onProgress({ playing: true, position: 61, duration: 100 });

    expect(await screen.findByText('1:01')).toBeVisible();
    expect(renders).toHaveBeenCalledTimes(before);
  });
});
