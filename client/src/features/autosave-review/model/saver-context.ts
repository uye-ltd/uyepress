import { createRequiredContext } from '@/shared/lib/react';

import type { DraftSaver } from './draft-saver';

const { Provider, useValue } = createRequiredContext<DraftSaver>('DraftSaverContext');

/** Provides the draft saver shared by every editor of the workspace. */
export const DraftSaverProvider = Provider;

/** Returns the draft saver from the nearest `ReviewDraftProvider`. */
export const useDraftSaver = useValue;
