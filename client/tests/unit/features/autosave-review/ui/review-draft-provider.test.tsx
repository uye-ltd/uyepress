import { waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { useDraftStore } from '@/features/autosave-review/model/draft-store';
import { keepDrafts } from '@/features/autosave-review/model/kept-drafts';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

it('saves the edits that an ended session left unsaved', async () => {
  const review = makeReview({ id: 'r1' });
  const reviewRepository = createFakeReviewRepository([review]);
  const update = vi.spyOn(reviewRepository, 'update');
  const tech = makeTech({ artist: 'Lustmord' });
  useDraftStore.getState().hydrate(review);
  useDraftStore.getState().edit('r1', { tech });
  keepDrafts();

  renderWithProviders(<p>Workspace</p>, { reviewRepository });

  await waitFor(() => {
    expect(useDraftStore.getState().drafts['r1']?.status).toBe('saved');
  });
  expect(update).toHaveBeenCalledWith('r1', { tech }, { keepalive: false });
  expect(sessionStorage.getItem('uyepress-unsaved-drafts')).toBeNull();
});
