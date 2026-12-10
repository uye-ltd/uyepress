import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';

import styles from './segmented-control.module.css';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group. */
  readonly label: string;
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onValueChange: (value: T) => void;
  readonly disabled?: boolean;
  /** Fills the width of its parent with equal segments. */
  readonly stretch?: boolean;
}

/** Group of mutually exclusive toggle buttons; exactly one stays pressed. */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onValueChange,
  disabled = false,
  stretch = false,
}: SegmentedControlProps<T>): ReactNode {
  return (
    <ToggleGroup
      aria-label={label}
      className={styles.group}
      data-stretch={stretch || undefined}
      value={[value]}
      disabled={disabled}
      onValueChange={(next) => {
        const selected = options.find((option) => next.includes(option.value));
        if (selected !== undefined && selected.value !== value) {
          onValueChange(selected.value);
        }
      }}
    >
      {options.map((option) => (
        <Toggle
          key={option.value}
          value={option.value}
          className={styles.item}
          {...(option.description === undefined ? {} : { title: option.description })}
        >
          {option.label}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
