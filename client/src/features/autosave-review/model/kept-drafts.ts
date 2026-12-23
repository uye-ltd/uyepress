import * as z from 'zod';

import type { ReviewBody } from '@/entities/review';
import { apiSchemas } from '@/shared/api';

import { useDraftStore } from './draft-store';
import type { DraftField, ReviewDraft } from './draft-store';

const STORAGE_KEY = 'uyepress-unsaved-drafts';

const FIELDS = ['body', 'tech', 'post_mode'] as const satisfies readonly DraftField[];

const keptDraftsSchema = z.record(
  z.string(),
  z.object({
    body: z.custom<ReviewBody | null>((value) => typeof value === 'object'),
    tech: apiSchemas.zTechPart,
    post_mode: apiSchemas.zPostMode,
    bodyVersion: z.number(),
    baseUpdatedAt: z.string(),
    dirty: z.array(z.enum(FIELDS)),
  }),
);

/** Keeps unsaved edits in the tab before the page leaves for the sign-in. */
export function keepDrafts(): void {
  const unsaved = Object.entries(useDraftStore.getState().drafts)
    // The answer to a request in flight is lost with the page, so all its fields count as edited.
    .map(([id, draft]) => [id, draft.saving ? { ...draft, dirty: FIELDS } : draft] as const)
    .filter(([, draft]) => draft.dirty.length > 0);
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(unsaved)));
}

/** Loads the edits kept by `keepDrafts`; call it once, when the application starts. */
export function restoreDrafts(): void {
  try {
    const kept = keptDraftsSchema.parse(JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}'));
    const drafts = Object.entries(kept).map(([id, draft]): [string, ReviewDraft] => [
      id,
      { ...draft, saving: false, status: 'pending', error: undefined },
    ]);
    useDraftStore.setState({ drafts: Object.fromEntries(drafts) });
  } catch {
    // Damaged, or written by another release.
    forgetKeptDrafts();
  }
}

/** Drops the kept edits, once the open workspace takes care of them. */
export function forgetKeptDrafts(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}
