import { Slider as BaseSlider } from '@base-ui/react/slider';
import type { ReactNode } from 'react';

import styles from './slider.module.css';

export interface SliderProps {
  /** Accessible name. */
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly disabled?: boolean;
  /** Says the value in words, such as `2:14`. */
  readonly formatValue: (value: number) => string;
  /** Called on every step of a drag. */
  readonly onValueChange: (value: number) => void;
  /** Called with the chosen value when a drag or a key press ends. */
  readonly onValueCommit: (value: number) => void;
}

/** Horizontal slider from zero to `max` with a step of one. */
export function Slider({
  label,
  value,
  max,
  disabled = false,
  formatValue,
  onValueChange,
  onValueCommit,
}: SliderProps): ReactNode {
  return (
    <BaseSlider.Root
      value={value}
      min={0}
      max={max}
      disabled={disabled}
      onValueChange={onValueChange}
      onValueCommitted={onValueCommit}
    >
      <BaseSlider.Control className={styles.control}>
        <BaseSlider.Track className={styles.track}>
          <BaseSlider.Indicator className={styles.indicator} />
          <BaseSlider.Thumb
            className={styles.thumb}
            aria-label={label}
            getAriaValueText={(_, current) => formatValue(current)}
          />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}
