import { Field } from '@base-ui/react/field';
import type { ReactNode } from 'react';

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
  readonly type?: 'text' | 'search' | 'url' | 'number' | 'datetime-local';
  /** Lowest accepted value, for date and number inputs. */
  readonly min?: string;
  readonly inputMode?: 'text' | 'numeric' | 'url' | 'search';
  readonly disabled?: boolean;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
  /** Controls rendered next to the label, such as a reset button. */
  readonly labelAction?: ReactNode;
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
  min,
  disabled = false,
  hideLabel = false,
  labelAction,
}: TextFieldProps): ReactNode {
  return (
    <Field.Root
      {...(name === undefined ? {} : { name })}
      invalid={error !== undefined}
      disabled={disabled}
      className={styles.field}
    >
      <div className={hideLabel ? styles.visuallyHidden : styles.labelRow}>
        <Field.Label className={styles.label}>{label}</Field.Label>
        {labelAction}
      </div>
      <Field.Control
        type={type}
        value={value}
        placeholder={placeholder}
        inputMode={inputMode}
        {...(min === undefined ? {} : { min })}
        onValueChange={(next) => {
          onChange(next);
        }}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
        className={styles.control}
      />
      {description !== undefined && (
        <Field.Description className={styles.description}>{description}</Field.Description>
      )}
      <Field.Error match={error !== undefined} className={styles.error}>
        {error}
      </Field.Error>
    </Field.Root>
  );
}
