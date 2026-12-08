import type { ReactNode } from 'react';

import styles from './select-field.module.css';

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface SelectFieldProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
  readonly onValueChange: (value: T) => void;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
}

/** Labelled native select. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onValueChange,
  hideLabel = false,
}: SelectFieldProps<T>): ReactNode {
  return (
    <label className={styles.field}>
      <span className={hideLabel ? styles.visuallyHidden : styles.label}>{label}</span>
      <select
        className={styles.select}
        value={value}
        onChange={(event) => {
          const selected = options.find((option) => option.value === event.target.value);
          if (selected !== undefined) {
            onValueChange(selected.value);
          }
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
