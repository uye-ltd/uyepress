import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Button, Icon, useToast } from '@/shared/ui';

import { useSelectCover } from '../model/use-select-cover';

export interface CoverSelectProps {
  readonly reviewId: string;
  readonly coverId: string;
  readonly selected: boolean;
}

/** "Use this cover" button; on the cover in use it is disabled and says so. */
export function CoverSelect({ reviewId, coverId, selected }: CoverSelectProps): ReactNode {
  const select = useSelectCover(reviewId);
  const toast = useToast();
  return (
    <Button
      variant={selected ? 'secondary' : 'primary'}
      disabled={selected || select.isPending}
      focusableWhenDisabled
      onClick={() => {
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
    >
      {selected ? (
        <>
          <Icon name="check" size="sm" />
          Current cover
        </>
      ) : (
        'Use this cover'
      )}
    </Button>
  );
}
