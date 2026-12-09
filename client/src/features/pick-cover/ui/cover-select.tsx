import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Checkbox, useToast } from '@/shared/ui';

import { useSelectCover } from '../model/use-select-cover';

export interface CoverSelectProps {
  readonly reviewId: string;
  readonly coverId: string;
  readonly selected: boolean;
}

/** "Use this cover" checkbox: choosing selects the cover, and the choice cannot be undone here. */
export function CoverSelect({ reviewId, coverId, selected }: CoverSelectProps): ReactNode {
  const select = useSelectCover(reviewId);
  const toast = useToast();
  return (
    <Checkbox
      look="highlight"
      label="Use this cover"
      checked={selected}
      disabled={select.isPending}
      onCheckedChange={(next) => {
        if (!next) {
          return;
        }
        select.mutate(coverId, {
          onError: (error) => {
            toast.show({
              title: 'Could not select the cover',
              description: getErrorMessage(error),
              type: 'error',
            });
          },
        });
      }}
    />
  );
}
