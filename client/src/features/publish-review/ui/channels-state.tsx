import type { ReactNode } from 'react';

import { getErrorMessage } from '@/shared/api';
import { Spinner } from '@/shared/ui';

import { InlineError } from './inline-error';

/** Loading or failure of the channel list in a dialog. */
export function ChannelsState({ error }: { readonly error: Error | null }): ReactNode {
  return error === null ? (
    <Spinner label="Loading channels" />
  ) : (
    <InlineError title="Could not load channels" description={getErrorMessage(error)} />
  );
}
