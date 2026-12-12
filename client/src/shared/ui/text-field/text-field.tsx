import { Field as BaseField } from '@base-ui/react/field';
import type { ReactNode } from 'react';

import { Field } from '../field';

import styles from './text-field.module.css';

export interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly name?: string;
  readonly onBlur?: () => void;
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  /** Validation message; the field is marked invalid while it is set. */
  readonly error?: string | undefined;
  readonly description?: string;
  readonly placeholder?: string;
  readonly type?: 'text' | 'search' | 'url' | 'number' | 'datetime-local' | 'password';
  /** Hint for the browser's autofill, such as `current-password`. */
  readonly autoComplete?: string;
  /** Lowest accepted value, for date and number inputs. */
  readonly min?: string;
  readonly inputMode?: 'text' | 'numeric' | 'url' | 'search';
  /** Longest text the field accepts. */
  readonly maxLength?: number;
  readonly disabled?: boolean;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
  /** Controls rendered next to the label, such as a reset button. */
  readonly labelAction?: ReactNode;
  /** Dashed outline and a shorter control, for a field that adds an item to a row. */
  readonly compact?: boolean;
}

/** The attributes that have a value. */
function defined<T extends object>(attributes: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(attributes).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** Labelled single-line text input with description and validation message. */
export function TextField({
  label,
  value,
  onChange,
  name,
  onBlur,
  onKeyDown,
  error,
  description,
  placeholder,
  type = 'text',
  inputMode,
  autoComplete,
  min,
  maxLength,
  disabled = false,
  hideLabel = false,
  labelAction,
  compact,
}: TextFieldProps): ReactNode {
  return (
    <Field
      label={label}
      hideLabel={hideLabel}
      labelAction={labelAction}
      error={error}
      disabled={disabled}
      {...(name === undefined ? {} : { name })}
      {...(description === undefined ? {} : { description })}
    >
      <BaseField.Control
        type={type}
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        {...defined({ autoComplete, min, maxLength })}
        onValueChange={(next) => {
          onChange(next);
        }}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        data-compact={compact}
        className={styles.control}
      />
    </Field>
  );
}
