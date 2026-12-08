import { Toast } from '@base-ui/react/toast';
import { useMemo } from 'react';

import type { Toaster } from './toast';

/** Returns a function that shows toasts; requires a `ToastProvider`. */
export function useToast(): Toaster {
  const manager = Toast.useToastManager();
  return useMemo(
    () => ({
      show: ({ title, description, type, link }) => {
        manager.add({
          title,
          description,
          type,
          data: link,
          priority: type === 'error' ? 'high' : 'low',
        });
      },
    }),
    [manager],
  );
}
