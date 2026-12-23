import { beforeEach, describe, expect, it } from 'vitest';

import {
  hasUnsavedDrafts,
  resetDraftStore,
  useDraftStore,
} from '@/features/autosave-review/model/draft-store';
import {
  forgetKeptDrafts,
  keepDrafts,
  restoreDrafts,
} from '@/features/autosave-review/model/kept-drafts';
import { makeReview, makeTech } from '@tests/support/review';

const STORAGE_KEY = 'uyepress-unsaved-drafts';
const body = {
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Slow drones' }] }],
};
const drafts = () => useDraftStore.getState().drafts;

/** Leaves the page and starts the application again. */
function leaveAndReturn(): void {
  keepDrafts();
  resetDraftStore();
  restoreDrafts();
}

beforeEach(() => {
  sessionStorage.clear();
  useDraftStore.getState().hydrate(makeReview({ id: 'r1' }));
  useDraftStore.getState().hydrate(makeReview({ id: 'r2' }));
});

describe('keepDrafts and restoreDrafts', () => {
  it('brings back the edits the server lacks, and only those', () => {
    useDraftStore.getState().edit('r1', { body });

    leaveAndReturn();

    expect(Object.keys(drafts())).toEqual(['r1']);
    expect(drafts()['r1']).toMatchObject({ body, dirty: ['body'], status: 'pending' });
    expect(hasUnsavedDrafts()).toBe(true);
  });

  it('keeps an edit whose save failed or is still running', () => {
    const store = useDraftStore.getState();
    const tech = makeTech({ artist: 'Lustmord' });
    store.edit('r1', { tech });
    store.failSave('r1', store.startSave('r1'), new Error('401'));
    store.edit('r2', { body });
    store.startSave('r2');

    leaveAndReturn();

    expect(drafts()['r1']).toMatchObject({ tech, dirty: ['tech'], saving: false });
    expect(drafts()['r2']?.dirty).toContain('body');
  });

  it('survives a second failed attempt to sign in', () => {
    useDraftStore.getState().edit('r1', { body });

    leaveAndReturn();
    resetDraftStore();
    restoreDrafts();

    expect(drafts()['r1']?.body).toEqual(body);
  });

  it('starts empty without kept edits, and after they were forgotten', () => {
    useDraftStore.getState().edit('r1', { body });
    keepDrafts();
    forgetKeptDrafts();

    restoreDrafts();

    expect(drafts()).toEqual({});
  });

  it.each(['{', '{"r1":{"body":null}}', '[]'])('ignores damaged storage: %s', (stored) => {
    resetDraftStore();
    sessionStorage.setItem(STORAGE_KEY, stored);

    restoreDrafts();

    expect(drafts()).toEqual({});
    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});
