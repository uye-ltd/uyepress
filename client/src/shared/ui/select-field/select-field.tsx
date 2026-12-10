import { Select } from '@base-ui/react/select';
import type { ReactNode } from 'react';

import { Field } from '../field';

import { SelectMenu } from './select-menu';
import type { SelectOption } from './select-menu';

export interface SelectFieldProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
  readonly onValueChange: (value: T) => void;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
}

/** Labelled menu for choosing one option. */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onValueChange,
  hideLabel = false,
}: SelectFieldProps<T>): ReactNode {
  return (
    <Field label={label} hideLabel={hideLabel} nativeLabel={false}>
      <Select.Root
        modal={false}
        items={options}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onValueChange(next);
          }
        }}
      >
        <SelectMenu options={options} />
      </Select.Root>
    </Field>
  );
}
