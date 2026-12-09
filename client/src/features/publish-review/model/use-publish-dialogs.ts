import { useState } from 'react';

import { useToast } from '@/shared/ui';

import type { PublishErrorMessage } from './publish-error';

export type OpenDialog = 'now' | 'schedule' | 'test' | null;

export interface PublishDialogs {
  readonly dialog: OpenDialog;
  readonly open: (dialog: OpenDialog) => void;
  /** Handler for a dialog's `onOpenChange`: closes on `false`. */
  readonly onOpenChange: (open: boolean) => void;
  /** Shows the failure of a send action as a toast. */
  readonly report: (outcome: Promise<PublishErrorMessage | undefined>) => void;
}

/** Which publishing dialog is open, and reporting of failed send actions. */
export function usePublishDialogs(): PublishDialogs {
  const toast = useToast();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  return {
    dialog,
    open: setDialog,
    onOpenChange: (open) => {
      if (!open) {
        setDialog(null);
      }
    },
    report: (outcome) => {
      void outcome.then((failure) => {
        if (failure !== undefined) {
          toast.show({ ...failure, type: 'error' });
        }
      });
    },
  };
}
