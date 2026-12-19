import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand';

import { PlaybackError } from '@/entities/playback';
import type { Album, PlaybackSignIn, SignInState } from '@/entities/playback';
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

/** Stands in for the artist field of the tech part form. */
function ArtistButton({ review }: { readonly review: Review }) {
  const draft = useReviewDraft(review);
  return (
    <button
      type="button"
      onClick={() => {
        draft.setTech({ ...review.tech, artist: 'VA' });
      }}
    >
      Edit the artist to VA
    </button>
  );
}

/** Stands in for the links of the tech part form. */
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
  {
    albums,
    signIn,
    delayMs = 20,
  }: { albums?: readonly Album[]; signIn?: PlaybackSignIn; delayMs?: number } = {},
) {
  const bandcamp = createFakePlaybackAdapter('bandcamp');
  const spotify = createFakePlaybackAdapter('spotify');
  const albumRepository = createFakeAlbumRepository(
    albums ?? [makeAlbum('bandcamp'), makeAlbum('spotify')],
  );
  const reviewRepository = createFakeReviewRepository(reviews);
  const tracks = vi.spyOn(albumRepository, 'tracks');
  const tree = (id: string, shown = true) => (
    <AlbumPlayerProvider reviewId={id}>
      {shown && <AlbumPlayer />}
      {reviews[0] !== undefined && <LinkField review={reviews[0]} />}
      {reviews[0] !== undefined && <ArtistButton review={reviews[0]} />}
    </AlbumPlayerProvider>
  );
  const view = renderWithProviders(tree('r1'), {
    reviewRepository,
    albumRepository,
    delayMs,
    playbackAdapters: [bandcamp.adapter, { ...spotify.adapter, ...(signIn && { signIn }) }],
  });
  return {
    ...view,
    bandcamp,
    spotify,
    tracks,
    reviewRepository,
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

function makeSignIn(
  initial: SignInState = { status: 'signed-out', problem: null },
  obstacle: () => Promise<string | null> = () => Promise.resolve(null),
) {
  const state = createStore<SignInState>()(() => initial);
  const start = vi.fn<() => Promise<void>>(() => Promise.resolve());
  return { state, obstacle: vi.fn(obstacle), start };
}

/** Album of "Artist - One" and so on, as Bandcamp names compilation tracks; the last has no artist. */
function makeCompilation(): Album {
  const { tracks, ...album } = makeAlbum('bandcamp');
  return {
    ...album,
    tracks: tracks.map((track) =>
      track.title === 'Four'
        ? track
        : { ...track, title: `Time Cow - ${track.title}`, artist: 'Time Cow' },
    ),
  };
}

function compilationReview(artist: string): Review {
  const review = reviewWith({ bandcamp: BANDCAMP_URL });
  return { ...review, tech: { ...review.tech, artist } };
}

describe('AlbumPlayer', () => {
  it.each(['VA', ' va '])('names the artist of each track when the artist is "%s"', async (va) => {
    renderPlayer([compilationReview(va)], { albums: [makeCompilation()] });

    const one = await row('One');
    expect(within(one).getByText('One')).toBeVisible();
    expect(within(one).getByText('Time Cow')).toBeVisible();
    expect(one).toHaveAttribute('title', 'Time Cow – One');
    expect(await row('Two')).toHaveAttribute('title', 'Time Cow – Two: not available to stream');
    expect(await row('Four')).toHaveAttribute('title', 'Four');
  });

  it('keeps the titles of other albums, until the artist is edited to VA', async () => {
    renderPlayer([compilationReview('Vast')], { albums: [makeCompilation()] });

    expect(within(await row('One')).getByText('Time Cow - One')).toBeVisible();
    expect(screen.queryByText('Time Cow')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Edit the artist to VA' }));

    expect(within(await row('One')).getByText('Time Cow')).toBeVisible();
  });

  it('prefers Spotify', async () => {
    const { spotify, tracks } = renderPlayer([reviewWith(both)]);

    expect(await button('Spotify')).toHaveAttribute('aria-pressed', 'true');
    await pressPlay();

    expect(spotify.titles()).toEqual(['One']);
    expect(tracks.mock.calls).toEqual([[SPOTIFY_URL]]);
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

  describe('refreshing the tracks', () => {
    const original = makeAlbum('bandcamp');
    const refreshed = (without: readonly string[] = []): Album => ({
      ...original,
      tracks: [
        ...original.tracks.filter((track) => !without.includes(track.id)),
        { ...original.tracks[0]!, id: 'bandcamp-9', position: 9, title: 'Nine' },
      ],
    });

    it('replaces the list with the fresh one', async () => {
      const { tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
        albums: [original],
      });
      await row('One');
      tracks.mockImplementation((_, options) =>
        Promise.resolve(options?.refresh === true ? refreshed() : original),
      );

      await userEvent.click(await button('Refresh tracks'));

      expect(await button(/Nine/)).toBeEnabled();
      expect(tracks).toHaveBeenLastCalledWith(BANDCAMP_URL, { refresh: true });
    });

    it('is busy and cannot be pressed again while it loads', async () => {
      const { tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
        albums: [original],
      });
      await row('One');
      let finish: (album: Album) => void = () => undefined;
      tracks.mockImplementation(() => new Promise<Album>((resolve) => (finish = resolve)));

      const refresh = await button('Refresh tracks');
      await userEvent.click(refresh);

      await waitFor(() => {
        expect(refresh).toHaveAttribute('aria-disabled', 'true');
      });
      expect(refresh).toHaveAttribute('aria-busy', 'true');
      expect(refresh).toHaveFocus();
      await userEvent.click(refresh);
      expect(tracks).toHaveBeenCalledTimes(2);

      finish(refreshed());
      expect(await button(/Nine/)).toBeVisible();
      await waitFor(() => {
        expect(refresh).toHaveAttribute('aria-disabled', 'false');
      });
      expect(refresh).toHaveAttribute('aria-busy', 'false');
    });

    it('reports a failure in a toast and keeps the list', async () => {
      const { tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
        albums: [original],
      });
      await row('One');
      tracks.mockRejectedValue(new Error('Bandcamp is unavailable'));

      const refresh = await button('Refresh tracks');
      await userEvent.click(refresh);

      expect((await screen.findAllByText('Could not refresh the tracks'))[0]).toBeVisible();
      expect(await row('One')).toBeEnabled();
      expect(screen.queryByText('Could not load the tracks')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(refresh).toHaveAttribute('aria-disabled', 'false');
      });
    });

    it('does not interrupt the track that plays', async () => {
      const { bandcamp, tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
        albums: [original],
      });
      await userEvent.click(await row('Three'));
      expect(await button('Pause')).toBeVisible();
      tracks.mockResolvedValue(refreshed());

      await userEvent.click(await button('Refresh tracks'));

      expect(await button(/Nine/)).toBeVisible();
      expect(await row('Three')).toHaveAttribute('aria-current', 'true');
      expect(await button('Pause')).toBeVisible();
      expect(bandcamp.titles()).toEqual(['Three']);
      expect(bandcamp.last().session.stop).not.toHaveBeenCalled();
    });

    it('keeps playing and navigating when the playing track is gone', async () => {
      const { bandcamp, tracks } = renderPlayer([reviewWith({ bandcamp: BANDCAMP_URL })], {
        albums: [original],
      });
      await userEvent.click(await row('Three'));
      tracks.mockResolvedValue(refreshed(['bandcamp-3']));

      await userEvent.click(await button('Refresh tracks'));

      expect(await button(/Nine/)).toBeVisible();
      expect(screen.queryByRole('button', { name: /Three/ })).not.toBeInTheDocument();
      expect(await button('Pause')).toBeVisible();
      expect(bandcamp.last().session.stop).not.toHaveBeenCalled();

      await userEvent.click(await button('Pause'));
      expect(bandcamp.last().session.setPlaying).toHaveBeenCalledWith(false);
      expect(await button('Play')).toBeVisible();

      await userEvent.click(await button('Next track'));
      expect(bandcamp.titles()).toEqual(['Three', 'Four']);
      expect(await row('Four')).toHaveAttribute('aria-current', 'true');
    });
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
    const { spotify } = renderPlayer([reviewWith(both)]);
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

describe('Signing in', () => {
  it('shows the tracks and connects on request only', async () => {
    const signIn = makeSignIn();
    renderPlayer([reviewWith(both)], { signIn });

    expect(await screen.findByText('Sign in to Spotify to play')).toBeVisible();
    expect(await row('One')).toBeDisabled();
    expect(await button('Play')).toHaveAttribute('aria-disabled', 'true');
    // Safari would not scroll the list otherwise.
    expect(screen.getByRole('list', { name: 'Tracks' })).toHaveAttribute('tabindex', '0');
    expect(signIn.start).not.toHaveBeenCalled();
    await userEvent.click(await button('Connect Spotify'));

    expect(signIn.start).toHaveBeenCalledOnce();
  });

  it('opens the player once the user is signed in', async () => {
    const signIn = makeSignIn({ status: 'signing-in', problem: null });
    const { spotify } = renderPlayer([reviewWith(both)], { signIn });
    expect(await screen.findByText('Connecting to Spotify…')).toBeVisible();
    signIn.state.setState({ status: 'signed-in' });

    await pressPlay();

    expect(spotify.titles()).toEqual(['One']);
    expect(screen.getByRole('list', { name: 'Tracks' })).not.toHaveAttribute('tabindex');
  });

  it('says why the last sign-in failed', async () => {
    renderPlayer([reviewWith(both)], {
      signIn: makeSignIn({ status: 'signed-out', problem: 'It failed' }),
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('It failed');
    expect(await button('Connect Spotify')).toBeVisible();
  });

  it('says why signing in is not possible, without the button', async () => {
    renderPlayer([reviewWith(both)], {
      signIn: makeSignIn(undefined, () => Promise.resolve('Not configured')),
    });

    expect(await screen.findByText('Not configured')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Connect Spotify' })).not.toBeInTheDocument();
  });

  it('retries when it cannot find out', async () => {
    const signIn = makeSignIn();
    signIn.obstacle.mockRejectedValueOnce(new PlaybackError('No answer'));
    renderPlayer([reviewWith(both)], { signIn });

    expect(await screen.findByRole('alert')).toHaveTextContent('No answer');
    await userEvent.click(await button('Try again'));

    expect(await button('Connect Spotify')).toBeVisible();
  });

  it('saves the edits before it leaves', async () => {
    const signIn = makeSignIn();
    const { reviewRepository } = renderPlayer([reviewWith(both)], { signIn, delayMs: 60_000 });
    const update = vi.spyOn(reviewRepository, 'update');
    await screen.findByText('Sign in to Spotify to play');
    fireEvent.change(screen.getByLabelText('Links'), { target: { value: JSON.stringify(both) } });
    await userEvent.click(await button('Connect Spotify'));

    await waitFor(() => {
      expect(signIn.start).toHaveBeenCalledOnce();
    });
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(
      signIn.start.mock.invocationCallOrder[0]!,
    );
  });

  it('waits for a save in progress', async () => {
    const signIn = makeSignIn();
    const { reviewRepository } = renderPlayer([reviewWith(both)], { signIn, delayMs: 0 });
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const original = reviewRepository.update.bind(reviewRepository);
    const update = vi.spyOn(reviewRepository, 'update').mockImplementation(async (...args) => {
      await held;
      return original(...args);
    });
    await screen.findByText('Sign in to Spotify to play');
    fireEvent.change(screen.getByLabelText('Links'), { target: { value: JSON.stringify(both) } });
    await waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    await userEvent.click(await button('Connect Spotify'));
    expect(signIn.start).not.toHaveBeenCalled();
    release();

    await waitFor(() => {
      expect(signIn.start).toHaveBeenCalledOnce();
    });
  });

  it('stays when the edits cannot be saved', async () => {
    const signIn = makeSignIn();
    const { reviewRepository } = renderPlayer([reviewWith(both)], { signIn, delayMs: 60_000 });
    vi.spyOn(reviewRepository, 'update').mockRejectedValue(new Error('x'));
    await screen.findByText('Sign in to Spotify to play');
    fireEvent.change(screen.getByLabelText('Links'), { target: { value: JSON.stringify(both) } });
    await userEvent.click(await button('Connect Spotify'));

    expect(await screen.findByRole('alert')).toHaveTextContent('edits are not saved');
    expect(signIn.start).not.toHaveBeenCalled();
  });

  it('stops the review and keeps the shared adapters connected', async () => {
    const other = reviewWith({ bandcamp: BANDCAMP_URL }, { id: 'r2' });
    const { spotify, show, unmount } = renderPlayer([reviewWith(both), other]);
    await pressPlay();
    show('r2');
    expect(spotify.release).not.toHaveBeenCalled();
    unmount();

    expect(spotify.last().session.stop).toHaveBeenCalledOnce();
    expect(spotify.release).not.toHaveBeenCalled();
  });
});
