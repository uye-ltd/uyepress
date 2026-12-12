import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import type { ReactNode } from 'react';

import styles from './toggle-grid.module.css';

export interface ToggleGridOption<T extends string> {
  readonly value: T;
  readonly label: string;
  /** Number shown after the label. */
  readonly count?: number | undefined;
}

export interface ToggleGridProps<T extends string> {
  /** Accessible name of the group. */
  readonly label: string;
  readonly values: readonly T[];
  readonly options: readonly ToggleGridOption<T>[];
  /** Receives the pressed values in the order of `options`. */
  readonly onValuesChange: (values: readonly T[]) => void;
}

/** Two columns of toggle buttons; any number of them can be pressed. */
export function ToggleGrid<T extends string>({
  label,
  values,
  options,
  onValuesChange,
}: ToggleGridProps<T>): ReactNode {
  return (
    <ToggleGroup
      multiple
      aria-label={label}
      className={styles.grid}
      value={values}
      onValueChange={(next) => {
        onValuesChange(
          options.map((option) => option.value).filter((value) => next.includes(value)),
        );
      }}
    >
      {options.map((option) => (
        <Toggle key={option.value} value={option.value} className={styles.item}>
          {option.label} {option.count !== undefined && <span>{option.count}</span>}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}
