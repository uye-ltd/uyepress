import type { ReactNode } from 'react';

import { Button } from '@/shared/ui';

import type { StatusButtonsProps } from './status-buttons-props';

/** Schedule and publish actions of a draft. */
export function DraftButtons({ sendable, open }: StatusButtonsProps): ReactNode {
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        {...sendable}
        onClick={() => {
          open('schedule');
        }}
      >
        Schedule
      </Button>
      <Button
        size="sm"
        {...sendable}
        onClick={() => {
          open('now');
        }}
      >
        Publish
      </Button>
    </>
  );
}
