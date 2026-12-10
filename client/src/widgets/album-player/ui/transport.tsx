import type { ReactNode } from 'react';

import { Icon } from '@/shared/ui';
import type { IconName } from '@/shared/ui';

import type { TransportCommands } from '../model/use-album-view';

import styles from './transport.module.css';

export interface TransportProps extends TransportCommands {
  readonly playing?: boolean;
}

/** Previous, play or pause, and next buttons. */
export function Transport({
  playing = false,
  onToggle,
  onPrevious,
  onNext,
}: TransportProps): ReactNode {
  return (
    <div className={styles.group} role="group" aria-label="Playback">
      <TransportButton label="Previous track" icon="previous" onClick={onPrevious} />
      <TransportButton
        main
        label={playing ? 'Pause' : 'Play'}
        icon={playing ? 'pause' : 'play'}
        onClick={onToggle}
      />
      <TransportButton label="Next track" icon="next" onClick={onNext} />
    </div>
  );
}

function TransportButton({
  label,
  icon,
  main = false,
  onClick,
}: {
  readonly label: string;
  readonly icon: IconName;
  readonly main?: boolean;
  readonly onClick: (() => void) | undefined;
}): ReactNode {
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={label}
      // Unlike `disabled`, keeps the focus when the last track starts.
      aria-disabled={onClick === undefined || undefined}
      data-main={main || undefined}
      onClick={onClick}
    >
      <Icon name={icon} size="sm" />
    </button>
  );
}
