import type { ReactNode } from 'react';

import type { AlbumService } from '@/entities/playback';
import { Button } from '@/shared/ui';

import { SERVICE_NAMES } from '../model/album-links';

/** Offers the other service of the review, when it has a link. */
export function SwitchButton({
  service,
  services,
  onSwitch,
}: {
  readonly service: AlbumService;
  readonly services: readonly AlbumService[];
  readonly onSwitch: (service: AlbumService) => void;
}): ReactNode {
  const other = services.find((candidate) => candidate !== service);
  return other === undefined ? null : (
    <Button
      variant="secondary"
      onClick={() => {
        onSwitch(other);
      }}
    >
      Switch to {SERVICE_NAMES[other]}
    </Button>
  );
}
