import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { ReactNode } from 'react';

import { Button } from '../button';
import type { ButtonProps } from '../button';

import styles from './dialog.module.css';

export interface DialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Heading of the dialog; a fullscreen dialog hides it visually. */
  readonly title: string;
  readonly description?: ReactNode;
  /** Content of a button that opens the dialog; omit to open it only through `open`. */
  readonly trigger?: ReactNode;
  readonly triggerVariant?: ButtonProps['variant'];
  readonly triggerSize?: ButtonProps['size'];
  /** `fullscreen` fills the viewport with a black block that the content lays out itself. */
  readonly size?: 'md' | 'fullscreen';
  readonly children: ReactNode;
}

/** Modal dialog with a title and an optional trigger button; Escape or the backdrop closes it. */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  trigger,
  triggerVariant = 'primary',
  triggerSize = 'md',
  size = 'md',
  children,
}: DialogProps): ReactNode {
  return (
    <BaseDialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
      }}
    >
      {trigger !== undefined && (
        <BaseDialog.Trigger render={<Button variant={triggerVariant} size={triggerSize} />}>
          {trigger}
        </BaseDialog.Trigger>
      )}
      <BaseDialog.Portal>
        {size === 'md' && <BaseDialog.Backdrop className={styles.backdrop} />}
        <BaseDialog.Popup className={styles.popup} data-size={size}>
          <BaseDialog.Title className={styles.title}>{title}</BaseDialog.Title>
          {description !== undefined && (
            <BaseDialog.Description className={styles.description}>
              {description}
            </BaseDialog.Description>
          )}
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
