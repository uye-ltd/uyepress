import type { Cover } from '@/entities/cover';
import { getErrorMessage } from '@/shared/api';
import { useToast } from '@/shared/ui';

import { COVER_TYPES, useUploadCover } from './use-upload-cover';

/** Uploads an image file as a cover, with type checking and error toasts; `onUploaded` gets the new cover. */
export function useCoverUpload(reviewId: string, onUploaded: (cover: Cover) => void) {
  const upload = useUploadCover(reviewId);
  const toast = useToast();

  const send = (file: File | undefined): void => {
    if (file === undefined || upload.isPending) {
      return;
    }
    if (!(COVER_TYPES as readonly string[]).includes(file.type)) {
      toast.show({ title: 'Choose a JPEG, PNG, or WebP image', type: 'error' });
      return;
    }
    upload.mutate(file, {
      onSuccess: onUploaded,
      onError: (error) => {
        toast.show({
          title: 'Could not upload the cover',
          description: getErrorMessage(error),
          type: 'error',
        });
      },
    });
  };

  return { send, pending: upload.isPending };
}
