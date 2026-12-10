import { Toast } from '@base-ui/react/toast';
import type { ReactNode } from 'react';

import { IconButton } from '../icon-button';

import styles from './toast.module.css';

/** What a toast reports; errors interrupt assistive technology, successes wait their turn. */
export interface ToastOptions {
  readonly title: string;
  readonly description?: string;
  readonly type: 'success' | 'error';
  /** A link shown under the description, such as the page the action created. */
  readonly link?: ToastLink;
}

/** Link of a toast; it opens in a new tab. */
export interface ToastLink {
  readonly href: string;
  readonly label: string;
}

function isToastLink(value: unknown): value is ToastLink {
  return typeof value === 'object' && value !== null && 'href' in value && 'label' in value;
}

/** Shows toast notifications from the nearest `ToastProvider`. */
export interface Toaster {
  show(options: ToastOptions): void;
}

function ToastList(): ReactNode {
  const { toasts } = Toast.useToastManager();
  return toasts.map((toast) => (
    <Toast.Root key={toast.id} toast={toast} className={styles.toast}>
      {/* Swiping the text would dismiss the toast instead of selecting it. */}
      <Toast.Title className={styles.title} data-selectable data-base-ui-swipe-ignore />
      <Toast.Description className={styles.description} data-selectable data-base-ui-swipe-ignore />
      {isToastLink(toast.data) && (
        <a className={styles.link} href={toast.data.href} target="_blank" rel="noreferrer">
          {toast.data.label}
        </a>
      )}
      <div className={styles.close}>
        <Toast.Close render={<IconButton label="Dismiss notification" icon="close" size="sm" />} />
      </div>
    </Toast.Root>
  ));
}

/** Holds toast state and renders the toast stack; mount once near the root. */
export function ToastProvider({
  children,
  timeout,
}: {
  readonly children: ReactNode;
  /** Milliseconds before a toast closes itself. */
  readonly timeout?: number;
}): ReactNode {
  return (
    <Toast.Provider {...(timeout === undefined ? {} : { timeout })}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className={styles.viewport}>
          <ToastList />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  );
}
