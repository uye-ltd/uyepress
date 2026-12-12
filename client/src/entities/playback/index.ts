export { createHttpAlbumRepository } from './api/http-album-repository';
export { createBandcampAdapter } from './lib/bandcamp-adapter';
export { createSpotifyAdapter } from './lib/spotify-adapter';
export { type SpotifyRedirect, takeSpotifyRedirect } from './lib/spotify-redirect';
export { PlaybackAdaptersProvider, usePlaybackAdapters } from './model/adapters-context';
export {
  type Album,
  type AlbumService,
  type AlbumTrack,
  firstPlayable,
  nearestPlayable,
} from './model/album';
export {
  type AlbumPlayback,
  createAlbumPlayback,
  type PlaybackState,
  usePlaybackState,
} from './model/album-playback';
export type {
  PlaybackAdapter,
  PlaybackProgress,
  PlaybackRequest,
  PlaybackSession,
  StartContext,
} from './model/playback-adapter';
export { getPlaybackErrorMessage, PlaybackError } from './model/playback-error';
export { albumQueries } from './model/queries';
export type { AlbumRepository, ReadOptions } from './model/repository';
export { AlbumRepositoryProvider, useAlbumRepository } from './model/repository-context';
export { type PlaybackSignIn, type SignInState, useSignInState } from './model/sign-in';
export { createSpotifySession, type SpotifySession } from './model/spotify-session';
