import { Switch as BaseSwitch } from '@base-ui/react/switch';
import type { ReactNode } from 'react';

import styles from './switch.module.css';

export interface SwitchProps {
  /** Accessible name of the switch. */
  readonly label: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly disabled?: boolean;
}

/** On/off switch. */
export function Switch({
  label,
  checked,
  onCheckedChange,
  disabled = false,
}: SwitchProps): ReactNode {
  return (
    <BaseSwitch.Root
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(next) => {
        onCheckedChange(next);
      }}
      className={styles.root}
    >
      <BaseSwitch.Thumb className={styles.thumb} />
    </BaseSwitch.Root>
  );
}
