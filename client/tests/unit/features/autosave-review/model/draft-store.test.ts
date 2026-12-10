import { beforeEach, describe, expect, it } from 'vitest';

import type { ReviewBody } from '@/entities/review';
import { resetDraftStore, useDraftStore } from '@/features/autosave-review/model/draft-store';
import { makeReview, makeTech } from '@tests/support/review';

const doc = (text: string): ReviewBody => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const review = makeReview({ id: 'r1', body: doc('old') });
const later = '2026-01-01T00:00:05.000Z';
const store = () => useDraftStore.getState();
const draft = () => store().drafts['r1'];

describe('useDraftStore', () => {
  beforeEach(() => {
    resetDraftStore();
    store().hydrate(review);
  });

  it('takes unsaved and unedited fields from the response of a save', () => {
    store().edit('r1', { post_mode: 'text' });
    const fields = store().startSave('r1');
    store().finishSave('r1', fields, {
      ...review,
      body: doc('server'),
      tech: makeTech({ artist: 'Server' }),
      post_mode: 'text',
      updated_at: later,
    });

    expect(draft()).toMatchObject({
      body: doc('server'),
      bodyVersion: 1,
      tech: { artist: 'Server' },
      post_mode: 'text',
      baseUpdatedAt: later,
      status: 'saved',
    });
  });

  it('keeps the saved fields as typed, although the server normalizes them', () => {
    store().edit('r1', { body: doc('mine'), tech: makeTech({ artist: 'Daniel ' }) });
    const fields = store().startSave('r1');
    store().finishSave('r1', fields, {
      ...review,
      body: doc('normalized'),
      tech: makeTech({ artist: 'Daniel' }),
      updated_at: later,
    });

    expect(draft()).toMatchObject({
      body: doc('mine'),
      bodyVersion: 0,
      tech: { artist: 'Daniel ' },
    });
  });

  it('keeps a field edited during the save', () => {
    store().edit('r1', { body: doc('mine') });
    const fields = store().startSave('r1');
    store().edit('r1', { tech: makeTech({ artist: 'Mine' }) });
    store().finishSave('r1', fields, {
      ...review,
      tech: makeTech({ artist: 'Server' }),
      updated_at: later,
    });

    expect(draft()).toMatchObject({ tech: { artist: 'Mine' }, dirty: ['tech'], status: 'pending' });
  });

  it('ignores the fields of a response older than the draft', () => {
    store().hydrate({ ...review, tech: makeTech({ artist: 'Newer' }), updated_at: later });
    store().edit('r1', { body: doc('mine') });
    const fields = store().startSave('r1');
    store().finishSave('r1', fields, { ...review, updated_at: '2026-01-01T00:00:01.000Z' });

    expect(draft()).toMatchObject({ tech: { artist: 'Newer' }, baseUpdatedAt: later });
  });

  it('takes the unedited fields of newer server data while an edit waits to be saved', () => {
    store().edit('r1', { body: doc('mine') });
    store().hydrate({
      ...review,
      body: doc('server'),
      tech: makeTech({ label: 'From the lookup' }),
      updated_at: later,
    });

    expect(draft()).toMatchObject({
      body: doc('mine'),
      bodyVersion: 0,
      tech: { label: 'From the lookup' },
      baseUpdatedAt: later,
      dirty: ['body'],
      status: 'pending',
    });
  });

  it('ignores server data read during a save, whose response decides', () => {
    store().edit('r1', { body: doc('mine') });
    store().startSave('r1');
    store().hydrate({ ...review, body: doc('server'), updated_at: later });

    expect(draft()).toMatchObject({ body: doc('mine'), baseUpdatedAt: review.updated_at });
  });

  it('keeps the editor when the response holds the same body', () => {
    store().edit('r1', { post_mode: 'text' });
    const fields = store().startSave('r1');
    store().finishSave('r1', fields, { ...review, post_mode: 'text', updated_at: later });

    expect(draft()).toMatchObject({ bodyVersion: 0 });
  });
});
