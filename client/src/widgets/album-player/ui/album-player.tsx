import { useRef } from 'react';
import type { ReactNode } from 'react';

import type { AlbumService } from '@/entities/playback';

import { SERVICES } from '../model/album-links';
import { useAlbumPlayer } from '../model/player-context';

import { AlbumContent } from './album-content';

import styles from './album-player.module.css';

/** Player of the open review's album, on Spotify or Bandcamp. */
export function AlbumPlayer(): ReactNode {
  const { links, service, selectService } = useAlbumPlayer();
  const section = useRef<HTMLElement>(null);
  if (links === null) {
    return null;
  }
  const url = service === null ? undefined : links[service];
  const switchService = (next: AlbumService): void => {
    selectService(next);
    // The button that offered the switch is gone; keep the keyboard focus in the player.
    section.current?.focus();
  };
  return (
    <section ref={section} className={styles.player} aria-label="Album player" tabIndex={-1}>
      {service === null || url === undefined ? (
        <p className={styles.empty}>Add a Spotify or Bandcamp link to listen</p>
      ) : (
        <AlbumContent
          url={url}
          service={service}
          services={SERVICES.filter((candidate) => links[candidate] !== undefined)}
          onSelect={selectService}
          onSwitch={switchService}
        />
      )}
    </section>
  );
}
