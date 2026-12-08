import { Toast } from '@base-ui/react/toast';
import { useMemo } from 'react';

import type { Toaster } from './toast';

/** Returns a function that shows toasts; requires a `ToastProvider`. */
export function useToast(): Toaster {
  const manager = Toast.useToastManager();
  return useMemo(
    () => ({
      show: ({ title, description, type }) => {
        manager.add({
          title,
          description,
          type,
          priority: type === 'error' ? 'high' : 'low',
        });
      },
    }),
    [manager],
  );
}
