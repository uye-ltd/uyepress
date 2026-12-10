import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { reviewKeys, ReviewNotFoundError } from '@/entities/review';
import type { Review } from '@/entities/review';
import { hasUnsavedDrafts } from '@/features/autosave-review/model/draft-store';
import { ReviewEditor } from '@/widgets/review-editor';
import { renderWithProviders } from '@tests/support';
import { createFakeChannelRepository } from '@tests/support/channel';
import { createFakeCoverRepository, makeCover } from '@tests/support/cover';
import { createTestQueryClient } from '@tests/support/query-client';
import {
  createFakeReviewRepository,
  makePublication,
  makeReview,
  makeTech,
} from '@tests/support/review';

function renderEditor(
  review = makeReview({ id: 'r1', cover_id: 'cover-1', tech_auto: makeTech() }),
) {
  const reviewRepository = createFakeReviewRepository([review]);
  const onDeleted = vi.fn();
  renderWithProviders(<ReviewEditor reviewId="r1" onDeleted={onDeleted} />, {
    reviewRepository,
    coverRepository: createFakeCoverRepository({ r1: [makeCover()] }),
  });
  return { reviewRepository, onDeleted };
}

describe('ReviewEditor', () => {
  it('shows the cover, post format, body, and tech part, and saves edits', async () => {
    const { reviewRepository } = renderEditor();
    const update = vi.spyOn(reviewRepository, 'update');

    expect(await screen.findByRole('heading', { name: 'Daniel Crommie Animosity' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Review text' })).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Open covers' })).toBeVisible();

    await userEvent.type(screen.getByRole('textbox', { name: 'Label' }), 'Cold Spring');
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        'r1',
        { tech: expect.objectContaining({ label: 'Cold Spring' }) },
        { keepalive: false },
      );
    });

    await userEvent.click(screen.getByRole('button', { name: 'Text' }));
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith('r1', { post_mode: 'text' }, { keepalive: false });
    });
    expect(screen.getByRole('button', { name: 'Text' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('locks the tech part while the lookup runs', async () => {
    renderEditor(makeReview({ id: 'r1', lookup_status: 'running' }));

    expect(
      await screen.findByText('The tech part fills in when the lookup finishes.'),
    ).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Artist' })).toBeDisabled();
  });

  it('deletes the review', async () => {
    const { onDeleted } = renderEditor();

    await userEvent.click(await screen.findByRole('button', { name: 'Delete review' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
  });

  it('drops the unsaved draft of a deleted review', async () => {
    const { reviewRepository, onDeleted } = renderEditor();
    vi.spyOn(reviewRepository, 'update').mockReturnValue(new Promise(() => undefined));

    await userEvent.type(await screen.findByRole('textbox', { name: 'Label' }), 'Cold');
    expect(hasUnsavedDrafts()).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Delete review' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledTimes(1);
    });
    expect(hasUnsavedDrafts()).toBe(false);
  });

  const published = (mode: 'caption' | 'text') =>
    makeReview({
      id: 'r1',
      status: 'published',
      post_mode: mode,
      publication: makePublication({ mode: 'caption', published_at: '2026-03-01T10:00:00Z' }),
    });

  it('locks the post format of a published review', async () => {
    renderEditor(published('caption'));
    expect(await screen.findByRole('button', { name: 'Text' })).toBeDisabled();
  });

  it('lets a format that differs from the sent post be put back', async () => {
    renderEditor(published('text'));
    expect(await screen.findByRole('button', { name: 'Photo + caption' })).toBeEnabled();
  });

  it('shows a missing review and other load failures', async () => {
    renderWithProviders(<ReviewEditor reviewId="missing" onDeleted={vi.fn()} />);
    expect(await screen.findByText('Review not found')).toBeVisible();
  });

  it('retries a failed load', async () => {
    const reviewRepository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    vi.spyOn(reviewRepository, 'get').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<ReviewEditor reviewId="r1" onDeleted={vi.fn()} />, {
      reviewRepository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });

    expect(await screen.findByText('Could not load the review')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Daniel Crommie Animosity' })).toBeVisible();
  });

  it('opens the cover viewer from the header sleeve', async () => {
    renderEditor();

    await userEvent.click(await screen.findByRole('button', { name: 'Open covers' }));

    const viewer = await screen.findByRole('dialog', { name: 'Covers' });
    expect(within(viewer).getByText('1 / 1')).toBeVisible();
  });

  it('invites adding a cover when the review has none and retries a failed cover load', async () => {
    const reviewRepository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    const coverRepository = createFakeCoverRepository({ r1: [] });
    vi.spyOn(coverRepository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<ReviewEditor reviewId="r1" onDeleted={vi.fn()} />, {
      reviewRepository,
      coverRepository,
    });

    await userEvent.click(await screen.findByRole('button', { name: /Could not load covers/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add cover' }));

    expect(await screen.findByRole('dialog', { name: 'Covers' })).toBeVisible();
  });

  it('keeps a pending mutation of one review out of the review opened next', async () => {
    const a = makeReview({
      id: 'r1',
      cover_id: 'cover-1',
      tech: makeTech({ artist: 'Alpha', title: 'First' }),
    });
    const b = makeReview({
      id: 'r2',
      cover_id: 'cover-1',
      tech: makeTech({ artist: 'Beta', title: 'Second' }),
    });
    const reviewRepository = createFakeReviewRepository([a, b]);
    const channelRepository = createFakeChannelRepository();
    await channelRepository.create({ title: 'Main', chat_id: '@uyepress', is_test: false });
    let resolvePublish: (review: Review) => void = () => undefined;
    vi.spyOn(reviewRepository, 'publish').mockReturnValue(
      new Promise<Review>((resolve) => {
        resolvePublish = resolve;
      }),
    );
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(reviewKeys.detail('r2'), b);
    const view = renderWithProviders(<ReviewEditor reviewId="r1" onDeleted={vi.fn()} />, {
      queryClient,
      reviewRepository,
      channelRepository,
      coverRepository: createFakeCoverRepository({ r1: [], r2: [] }),
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Publish' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Publish the post' }));
    await userEvent.click(await dialog.findByRole('button', { name: 'Publish now' }));
    await waitFor(() => {
      expect(reviewRepository.publish).toHaveBeenCalled();
    });

    view.rerender(<ReviewEditor reviewId="r2" onDeleted={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: /Beta/, hidden: true })).toBeVisible();
    resolvePublish({ ...a, status: 'published' });

    await waitFor(() => {
      expect(view.queryClient.getQueryData<Review>(reviewKeys.detail('r1'))?.status).toBe(
        'published',
      );
    });
    expect(view.queryClient.getQueryData<Review>(reviewKeys.detail('r2'))).toMatchObject({
      id: 'r2',
      status: 'draft',
    });
    expect(screen.getByRole('heading', { name: /Beta/, hidden: true })).toBeVisible();
  });

  it('keeps the editor when a background refetch fails but not when the review is gone', async () => {
    const reviewRepository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    const view = renderWithProviders(<ReviewEditor reviewId="r1" onDeleted={vi.fn()} />, {
      reviewRepository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });
    expect(await screen.findByRole('textbox', { name: 'Review text' })).toBeVisible();
    const get = vi.spyOn(reviewRepository, 'get').mockRejectedValueOnce(new Error('offline'));

    await act(() => view.queryClient.refetchQueries({ queryKey: reviewKeys.detail('r1') }));
    expect(view.queryClient.getQueryState(reviewKeys.detail('r1'))?.status).toBe('error');

    expect(get).toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Review text' })).toBeVisible();
    expect(screen.queryByText('Could not load the review')).not.toBeInTheDocument();

    get.mockRejectedValueOnce(new ReviewNotFoundError('r1'));
    await act(() => view.queryClient.refetchQueries({ queryKey: reviewKeys.detail('r1') }));
    expect(view.queryClient.getQueryState(reviewKeys.detail('r1'))?.status).toBe('error');
    expect(await screen.findByText('Review not found')).toBeVisible();
  });
});
