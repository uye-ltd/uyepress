import { Toolbar as BaseToolbar } from '@base-ui/react/toolbar';
import type { ReactNode } from 'react';

import { Tooltip } from '../tooltip';

import styles from './toolbar.module.css';

export interface ToolbarProps {
  /** Accessible name of the toolbar. */
  readonly label: string;
  readonly children: ReactNode;
}

/** Row of controls navigated with arrow keys as one tab stop. */
export function Toolbar({ label, children }: ToolbarProps): ReactNode {
  return (
    <BaseToolbar.Root aria-label={label} className={styles.toolbar}>
      {children}
    </BaseToolbar.Root>
  );
}

export interface ToolbarButtonProps {
  /** Accessible name; also shown in the tooltip. */
  readonly label: string;
  /** Keyboard shortcut shown in the tooltip, such as `⌘B`. */
  readonly shortcut?: string;
  /** Whether the formatting is active at the cursor; omit for plain actions. */
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

/** Toolbar button with a tooltip; acts as a toggle when `pressed` is set. */
export function ToolbarButton({
  label,
  shortcut,
  pressed,
  disabled = false,
  onClick,
  children,
}: ToolbarButtonProps): ReactNode {
  return (
    <Tooltip content={shortcut === undefined ? label : `${label} (${shortcut})`}>
      <BaseToolbar.Button
        className={styles.button}
        aria-label={label}
        {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
        disabled={disabled}
        // Keeps the editor selection while clicking.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={onClick}
      >
        {children}
      </BaseToolbar.Button>
    </Tooltip>
  );
}

/** Visual divider between groups of toolbar controls. */
export function ToolbarSeparator(): ReactNode {
  return <BaseToolbar.Separator className={styles.separator} />;
}
