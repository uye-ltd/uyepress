import type { ReactNode } from 'react';

import styles from './chip.module.css';

export interface ChipProps {
  readonly children: ReactNode;
  /** Shows a remove button with this accessible name. */
  readonly removeLabel?: string;
  readonly onRemove?: () => void;
  readonly disabled?: boolean;
}

/** Compact label, optionally removable. */
export function Chip({ children, removeLabel, onRemove, disabled = false }: ChipProps): ReactNode {
  return (
    <span className={styles.chip}>
      <span className={styles.text}>{children}</span>
      {onRemove !== undefined && (
        <button
          type="button"
          className={styles.remove}
          aria-label={removeLabel ?? 'Remove'}
          disabled={disabled}
          onClick={onRemove}
        >
          ×
        </button>
      )}
    </span>
  );
}

export interface ChipButtonProps {
  readonly children: ReactNode;
  readonly onClick: () => void;
  /** Accessible name when the visible text is not enough. */
  readonly label?: string;
  readonly title?: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
}

/** Clickable chip, such as a suggestion to add. */
export function ChipButton({
  children,
  onClick,
  label,
  title,
  disabled = false,
  pressed,
}: ChipButtonProps): ReactNode {
  return (
    <button
      type="button"
      className={styles.chipButton}
      onClick={onClick}
      disabled={disabled}
      {...(label === undefined ? {} : { 'aria-label': label })}
      {...(title === undefined ? {} : { title })}
      {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
    >
      {children}
    </button>
  );
}
