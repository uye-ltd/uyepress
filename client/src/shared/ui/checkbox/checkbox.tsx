import { Checkbox as BaseCheckbox } from '@base-ui/react/checkbox';
import type { ReactNode } from 'react';

import styles from './checkbox.module.css';

export interface CheckboxProps {
  /** Visible label; it names the checkbox. */
  readonly label: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly disabled?: boolean;
  /** `highlight` is a 44px yellow-outlined block that fills with yellow when checked, for black blocks. */
  readonly look?: 'default' | 'highlight';
}

/** Labelled checkbox; the whole row is the target. */
export function Checkbox({
  label,
  checked,
  onCheckedChange,
  disabled = false,
  look = 'default',
}: CheckboxProps): ReactNode {
  return (
    <label className={styles.row} data-look={look} data-checked={checked || undefined}>
      <BaseCheckbox.Root
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => {
          onCheckedChange(next);
        }}
        className={styles.box}
      >
        <BaseCheckbox.Indicator className={styles.indicator}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden>
            <path d="M5 12.5l5 5 9-10" />
          </svg>
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      {label}
    </label>
  );
}
