import { create } from 'zustand';

import type { PostMode, Review, ReviewBody, TechPart } from '@/entities/review';

/** Review fields the author edits locally and saves in the background. */
export type DraftField = 'body' | 'tech' | 'post_mode';

/** Save state shown next to the editor. */
export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

/** Local copy of a review's editable fields and its save state. */
export interface ReviewDraft {
  readonly body: ReviewBody | null;
  readonly tech: TechPart;
  readonly post_mode: PostMode;
  /** Changes whenever `body` is replaced from the server, so the editor reloads it. */
  readonly bodyVersion: number;
  /** `updated_at` of the newest server state this draft includes. */
  readonly baseUpdatedAt: string;
  /** Fields edited since the last request that saved them. */
  readonly dirty: readonly DraftField[];
  /** Whether a save request is in flight. */
  readonly saving: boolean;
  readonly status: SaveStatus;
  readonly error: unknown;
}

interface DraftState {
  readonly drafts: Readonly<Record<string, ReviewDraft>>;
  /** Loads server data unless local changes are waiting; keeps the editor when the body is unchanged. */
  hydrate: (review: Review) => void;
  edit: (id: string, changes: Partial<Pick<ReviewDraft, DraftField>>) => void;
  /** Starts a save of the edited fields, and of `resent` ones of a request it replaces. */
  startSave: (id: string, resent?: readonly DraftField[]) => readonly DraftField[];
  /** Ends a save of `fields` and takes the server's values of the fields nobody edited. */
  finishSave: (id: string, fields: readonly DraftField[], review: Review) => void;
  failSave: (id: string, fields: readonly DraftField[], error: unknown) => void;
  /** Forgets a review's draft, edits included; for a review that no longer exists. */
  discard: (id: string) => void;
}

const newer = (a: string, b: string): boolean => Date.parse(a) > Date.parse(b);
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function fromReview(review: Review, bodyVersion = 0): ReviewDraft {
  return {
    body: review.body,
    tech: review.tech,
    post_mode: review.post_mode,
    bodyVersion,
    baseUpdatedAt: review.updated_at,
    dirty: [],
    saving: false,
    status: 'idle',
    error: undefined,
  };
}

/** Returns what a draft takes from the response to a save of `saved`. */
function fromResponse(
  draft: ReviewDraft,
  saved: readonly DraftField[],
  review: Review,
): Partial<ReviewDraft> {
  // The server normalizes what it saves, so a field just sent would fight with the typing.
  const isForeign = (field: DraftField): boolean =>
    !saved.includes(field) && !draft.dirty.includes(field);
  return {
    baseUpdatedAt: review.updated_at,
    ...(isForeign('tech') ? { tech: review.tech } : {}),
    ...(isForeign('post_mode') ? { post_mode: review.post_mode } : {}),
    ...(isForeign('body') && !sameJson(review.body, draft.body)
      ? { body: review.body, bodyVersion: draft.bodyVersion + 1 }
      : {}),
  };
}

/** Whether a draft has nothing waiting to be saved. */
function isSettled(draft: ReviewDraft): boolean {
  return draft.dirty.length === 0 && !draft.saving;
}

/** Local drafts of reviews, kept for the session so switching reviews never drops an edit. */
export const useDraftStore = create<DraftState>()((set, get) => {
  const update = (id: string, change: (draft: ReviewDraft) => ReviewDraft): void => {
    const draft = get().drafts[id];
    if (draft !== undefined) {
      set({ drafts: { ...get().drafts, [id]: change(draft) } });
    }
  };
  return {
    drafts: {},
    hydrate: (review) => {
      const draft = get().drafts[review.id];
      if (draft === undefined) {
        set({ drafts: { ...get().drafts, [review.id]: fromReview(review) } });
        return;
      }
      if (!isSettled(draft) || !newer(review.updated_at, draft.baseUpdatedAt)) {
        return;
      }
      const bodyChanged = !sameJson(review.body, draft.body);
      update(review.id, (current) => ({
        ...fromReview(review, bodyChanged ? current.bodyVersion + 1 : current.bodyVersion),
        body: bodyChanged ? review.body : current.body,
        status: current.status,
      }));
    },
    edit: (id, changes) => {
      update(id, (draft) => ({
        ...draft,
        ...changes,
        dirty: [...new Set([...draft.dirty, ...(Object.keys(changes) as DraftField[])])],
        status: 'pending',
        error: undefined,
      }));
    },
    startSave: (id, resent = []) => {
      const fields = [...new Set([...resent, ...(get().drafts[id]?.dirty ?? [])])];
      update(id, (draft) => ({ ...draft, dirty: [], saving: true, status: 'saving' }));
      return fields;
    },
    finishSave: (id, fields, review) => {
      update(id, (draft) => ({
        ...draft,
        ...(newer(review.updated_at, draft.baseUpdatedAt)
          ? fromResponse(draft, fields, review)
          : {}),
        saving: false,
        status: draft.dirty.length > 0 ? 'pending' : 'saved',
      }));
    },
    failSave: (id, fields, error) => {
      update(id, (draft) => ({
        ...draft,
        saving: false,
        dirty: [...new Set([...draft.dirty, ...fields])],
        status: 'error',
        error,
      }));
    },
    discard: (id) => {
      set({
        drafts: Object.fromEntries(Object.entries(get().drafts).filter(([key]) => key !== id)),
      });
    },
  };
});

/** Whether the server may lack an edit of any draft. */
export function hasUnsavedDrafts(): boolean {
  return !Object.values(useDraftStore.getState().drafts).every(isSettled);
}

/** Forgets every draft; for tests. */
export function resetDraftStore(): void {
  useDraftStore.setState({ drafts: {} });
}
