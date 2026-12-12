import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { albumQueries, getPlaybackErrorMessage, useSignInState } from '@/entities/playback';
import type { AlbumService, PlaybackSignIn } from '@/entities/playback';
import { Button } from '@/shared/ui';

import { SERVICE_NAMES } from '../model/album-links';
import { useConnect } from '../model/use-connect';

import { PlayerNotice } from './player-notice';

/** Invites the user to sign in to a service, or says why that is not possible. */
export function SignInNotice({
  service,
  signIn,
}: {
  readonly service: AlbumService;
  readonly signIn: PlaybackSignIn;
}): ReactNode {
  const name = SERVICE_NAMES[service];
  const { status, problem } = useSignInState(signIn);
  const obstacle = useQuery(albumQueries.signInObstacle(service, signIn));
  const connect = useConnect(signIn);
  if (status === 'signing-in') {
    return <PlayerNotice>Connecting to {name}…</PlayerNotice>;
  }
  if (obstacle.isError) {
    return (
      <PlayerNotice
        alert
        action={
          <Button variant="secondary" onClick={() => void obstacle.refetch()}>
            Try again
          </Button>
        }
      >
        {getPlaybackErrorMessage(obstacle.error)}
      </PlayerNotice>
    );
  }
  if (typeof obstacle.data === 'string') {
    return <PlayerNotice>{obstacle.data}</PlayerNotice>;
  }
  const failure = connect.isError ? getPlaybackErrorMessage(connect.error) : problem;
  return (
    <PlayerNotice
      alert={failure !== null}
      action={
        // Absent until it is known that signing in is possible.
        obstacle.isSuccess && (
          <Button
            disabled={connect.isPending}
            onClick={() => {
              connect.mutate();
            }}
          >
            Connect {name}
          </Button>
        )
      }
    >
      {failure ?? `Sign in to ${name} to play`}
    </PlayerNotice>
  );
}
