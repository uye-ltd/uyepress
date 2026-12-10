import { Field as BaseField } from '@base-ui/react/field';
import type { ReactNode } from 'react';

import { VisuallyHidden } from '../visually-hidden';

import styles from './field.module.css';

export interface FieldProps {
  readonly label: string;
  /** Keeps the label for assistive technology only. */
  readonly hideLabel?: boolean;
  /** Set to false for a control that a `<label>` cannot name, such as a Base UI `Select`. */
  readonly nativeLabel?: boolean;
  /** Controls rendered next to the label, such as a reset button. */
  readonly labelAction?: ReactNode;
  readonly name?: string;
  readonly description?: string;
  /** Validation message; the field is marked invalid while it is set. */
  readonly error?: string | undefined;
  readonly disabled?: boolean;
  /** The control, a Base UI `Field.Control` or `Select.Root`. */
  readonly children: ReactNode;
}

/** Label, control, description, and validation message of one form field. */
export function Field({
  label,
  hideLabel = false,
  nativeLabel = true,
  labelAction,
  name,
  description,
  error,
  disabled = false,
  children,
}: FieldProps): ReactNode {
  const labelContent = (
    <>
      <BaseField.Label
        className={styles.label}
        nativeLabel={nativeLabel}
        {...(nativeLabel ? {} : { render: <div /> })}
      >
        {label}
      </BaseField.Label>
      {labelAction}
    </>
  );
  return (
    <BaseField.Root
      {...(name === undefined ? {} : { name })}
      invalid={error !== undefined}
      disabled={disabled}
      className={styles.field}
    >
      {hideLabel ? (
        <VisuallyHidden>{labelContent}</VisuallyHidden>
      ) : (
        <div className={styles.labelRow}>{labelContent}</div>
      )}
      {children}
      {description !== undefined && (
        <BaseField.Description className={styles.description}>{description}</BaseField.Description>
      )}
      <BaseField.Error match={error !== undefined} className={styles.error} data-selectable>
        {error}
      </BaseField.Error>
    </BaseField.Root>
  );
}
