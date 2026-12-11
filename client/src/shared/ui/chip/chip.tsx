import { Button as BaseButton } from '@base-ui/react/button';
import type { ReactNode } from 'react';

import { IconButton } from '../icon-button';

import styles from './chip.module.css';

export interface ChipProps {
  readonly children: ReactNode;
  /** Shows a remove button with this accessible name. */
  readonly removeLabel?: string;
  readonly onRemove?: () => void;
  /** Makes the text a button that starts editing. */
  readonly onEdit?: () => void;
  /** Accessible name of the text button. */
  readonly editLabel?: string;
  readonly disabled?: boolean;
}

/** Compact label, optionally editable and removable. */
export function Chip({
  children,
  removeLabel,
  onRemove,
  onEdit,
  editLabel,
  disabled = false,
}: ChipProps): ReactNode {
  return (
    <span className={styles.chip}>
      {onEdit === undefined ? (
        <span className={styles.text}>{children}</span>
      ) : (
        <button
          type="button"
          className={styles.edit}
          aria-label={editLabel}
          title={editLabel}
          disabled={disabled}
          onClick={onEdit}
        >
          {children}
        </button>
      )}
      {onRemove !== undefined && (
        <IconButton
          label={removeLabel ?? 'Remove'}
          icon="close"
          size="sm"
          disabled={disabled}
          onClick={onRemove}
        />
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
  /** Lets the label be selected as content, such as a tag to copy. */
  readonly selectable?: boolean;
}

/** Whether a press released over `target` ended a drag that selected its text. */
function endedSelection(event: {
  readonly detail: number;
  readonly currentTarget: Element;
}): boolean {
  const selection = window.getSelection();
  return (
    event.detail > 0 &&
    selection?.isCollapsed === false &&
    event.currentTarget.contains(selection.anchorNode)
  );
}

/** Clickable chip, such as a suggestion to add; a selectable one is a `span` with the button role so its text can be selected. */
export function ChipButton({
  children,
  onClick,
  label,
  title,
  disabled = false,
  pressed,
  selectable = false,
}: ChipButtonProps): ReactNode {
  const attributes = {
    className: styles.chipButton,
    ...(label === undefined ? {} : { 'aria-label': label }),
    ...(title === undefined ? {} : { title }),
    ...(pressed === undefined ? {} : { 'aria-pressed': pressed }),
  };
  if (!selectable) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} {...attributes}>
        {children}
      </button>
    );
  }
  return (
    <BaseButton
      nativeButton={false}
      render={<span />}
      data-selectable=""
      // Base UI's own `disabled` cancels pointerdown, which would stop the label from being selected.
      {...(disabled ? { 'aria-disabled': true, 'data-disabled': '', tabIndex: -1 } : {})}
      onClick={(event) => {
        if (!disabled && !endedSelection(event)) {
          onClick();
        }
      }}
      {...attributes}
    >
      {children}
    </BaseButton>
  );
}
