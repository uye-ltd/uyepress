import type { Logger } from '@/shared/lib/logger';

import type { PlaybackAdapter, PlaybackRequest, StartContext } from '../model/playback-adapter';
import { PlaybackError } from '../model/playback-error';
import type { SpotifySession } from '../model/spotify-session';

import { connectSpotifyDevice } from './spotify-device';
import type { SpotifyDevice } from './spotify-device';
import { createSpotifyPlayback } from './spotify-playback';
import type { SpotifyPlayback } from './spotify-playback';
import { loadSpotifySdk } from './spotify-sdk';
import type { SdkState, SpotifySdk } from './spotify-sdk';
import { sendCommand, sendWithRetries, SpotifyDeviceNotFoundError } from './spotify-web-api';

/** How long after a stop a late start or a recommendation is silenced. */
const SILENCE_MS = 5000;
const PAUSE_TIMEOUT_MS = 2000;

const ignore = (): undefined => undefined;

/**
 * Creates an adapter that plays Spotify albums in this browser. It keeps one device until
 * `release`, because Spotify needs seconds to learn of a new one.
 */
export function createSpotifyAdapter(
  session: SpotifySession,
  logger?: Pick<Logger, 'info'>,
): PlaybackAdapter {
  let device: SpotifyDevice | null = null;
  const confirmedDevices = new WeakSet<SpotifyDevice>();
  let playback: SpotifyPlayback | null = null;
  let silentUntil = 0;
  /** Commands run one after another, so that an old one does not land after a new one. */
  let commands: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(command: () => Promise<T>): Promise<T> => {
    const result = commands.then(command);
    commands = result.catch(ignore);
    return result;
  };
  const silence = (): void => {
    silentUntil = Date.now() + SILENCE_MS;
    if (device !== null) {
      const paused = device.player.pause().catch(ignore);
      const waited = new Promise((resolve) => {
        setTimeout(resolve, PAUSE_TIMEOUT_MS);
      });
      void enqueue(() => Promise.race([paused, waited]));
    }
  };
  const lose = (error: PlaybackError): void => {
    const opened = device;
    device = null;
    playback?.fail(error);
    opened?.close();
  };
  const onState = (state: SdkState | null): void => {
    if (playback !== null) {
      playback.onState(state);
    } else if (state?.paused === false && Date.now() < silentUntil) {
      silence();
    }
  };
  const connect = (sdk: SpotifySdk): SpotifyDevice =>
    connectSpotifyDevice(sdk, session, {
      onState,
      onTrackError: (error) => playback?.fail(error),
      onLost: lose,
      onConnectionEvent: (event) => logger?.info('Spotify SDK connection event', { event }),
    });

  session.state.subscribe(({ status, problem }) => {
    if (status === 'signed-out') {
      lose(new PlaybackError(problem ?? 'You are signed out of Spotify.'));
    }
  });

  /** Turns off what would play the album in another order; failures do not matter. */
  const playInOrder = (deviceId: string, { shuffle, repeat_mode }: SdkState): void => {
    const turnOff = (path: string, state: string): void => {
      enqueue(() => sendCommand(session, path, { state, device_id: deviceId })).catch(ignore);
    };
    if (shuffle) {
      turnOff('/shuffle', 'false');
    }
    if (repeat_mode !== 0) {
      turnOff('/repeat', 'off');
    }
  };

  const play = async (
    opened: SpotifyDevice,
    deviceId: string,
    request: PlaybackRequest,
    context: StartContext,
  ): Promise<void> => {
    const { album, track } = request;
    const { player } = opened;
    const freshDevice = !confirmedDevices.has(opened);
    const own = createSpotifyPlayback(player, request, context, {
      onStop: () => {
        if (playback === own) {
          playback = null;
          silence();
        }
      },
      onStarted: (state) => {
        playInOrder(deviceId, state);
      },
    });
    playback = own;
    context.attach(own.session);
    const isDone = (): boolean => !context.current() || own.started();
    await sendWithRetries(
      () =>
        enqueue(async () => {
          if (isDone()) {
            return new Response();
          }
          try {
            const response = await sendCommand(
              session,
              '/play',
              { device_id: deviceId },
              {
                context_uri: album.uri,
                offset: { uri: track.uri },
                position_ms: own.position(),
              },
            );
            if (response.ok) confirmedDevices.add(opened);
            return response;
          } finally {
            // Stopped while the request was on its way: it may have started the music.
            if (!context.current() && playback === null) {
              silence();
            }
          }
        }),
      isDone,
      freshDevice,
      (fields) =>
        logger?.info('Spotify playback command refused', {
          ...fields,
          freshDevice,
          msSinceReady: Date.now() - opened.readyAt,
        }),
    );
    own.expect();
  };

  const discardDevice = (opened: SpotifyDevice): void => {
    device = null;
    playback?.session.stop();
    opened.close();
  };

  const tryDevice = async (
    sdk: SpotifySdk,
    request: PlaybackRequest,
    context: StartContext,
    canReconnect: boolean,
  ): Promise<boolean> => {
    if (!context.current()) return false;
    if (device === null) {
      device = connect(sdk);
      device.player.activateElement().catch(ignore);
    }
    const opened = device;
    const stillCurrent = () => context.current() && device === opened;
    const deviceId = await opened.ready;
    if (!stillCurrent()) return false;
    try {
      await play(opened, deviceId, request, context);
      return false;
    } catch (error) {
      if (!stillCurrent()) return false;
      if (!(error instanceof SpotifyDeviceNotFoundError)) throw error;
      discardDevice(opened);
      if (!canReconnect) throw error;
      return true;
    }
  };

  return {
    service: 'spotify',
    signIn: session,
    start: async (request, context) => {
      // Safari lets the player start later only if it was unlocked in the click.
      device?.player.activateElement().catch(ignore);
      if (request.album.uri === null || request.track.uri === null) {
        throw new PlaybackError('Spotify cannot play this track.');
      }
      await session.accessToken();
      const sdk = await loadSpotifySdk();
      if (!context.current()) {
        return;
      }
      if (await tryDevice(sdk, request, context, true)) {
        await tryDevice(sdk, request, context, false);
      }
    },
    release: () => {
      const opened = device;
      if (opened !== null) discardDevice(opened);
    },
  };
}
