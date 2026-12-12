import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { reviewKeys } from '@/entities/review';
import type { Review, ReviewBody } from '@/entities/review';
import { renderPostMock } from '@/shared/mocks/render-post';
import { PostPreview } from '@/widgets/post-preview';
import { renderWithProviders } from '@tests/support';
import { createFakeCoverRepository, makeCover } from '@tests/support/cover';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const body = (text: string): ReviewBody => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text, marks: [{ type: 'bold' }] }] }],
});

function renderPreview(review: Review) {
  const reviewRepository = createFakeReviewRepository([review]);
  renderWithProviders(<PostPreview reviewId={review.id} />, {
    reviewRepository,
    coverRepository: createFakeCoverRepository({
      [review.id]: [makeCover({ id: 'cover-1', image_url: '/covers/cover-1.jpg' })],
    }),
  });
  return reviewRepository;
}

describe('PostPreview', () => {
  it('shows the cover above the caption and no problems for a ready post', async () => {
    renderPreview(makeReview({ id: 'r1', body: body('Cold.'), cover_id: 'cover-1' }));

    const preview = await screen.findByRole('region', { name: 'Post preview' });
    expect(await within(preview).findByRole('img', { name: 'Cover' })).toHaveAttribute(
      'src',
      '/covers/cover-1.jpg',
    );
    expect(within(preview).getByText('Cold.').tagName).toBe('STRONG');
    expect(within(preview).queryByText('Before publishing')).not.toBeInTheDocument();
  });

  it('shows a link preview in text mode and lists problems in words', async () => {
    renderPreview(makeReview({ id: 'r1', post_mode: 'text' }));

    const preview = await screen.findByRole('region', { name: 'Post preview' });
    expect(within(preview).getByLabelText('Link preview')).toHaveTextContent('No cover');
    const problems = within(preview).getByRole('list');
    expect(within(problems).getAllByRole('listitem')).toHaveLength(1);
    expect(problems).toHaveTextContent('Select a cover.');
  });

  it('explains why a local cover cannot be previewed as a link and flags the text limit', async () => {
    const cover = makeCover({ origin: 'upload' });
    const review = makeReview({
      id: 'r1',
      post_mode: 'text',
      body: body('x'.repeat(4100)),
      cover_id: cover.id,
    });
    const reviewRepository = createFakeReviewRepository([review]);
    vi.spyOn(reviewRepository, 'render').mockImplementation((draft) =>
      Promise.resolve(renderPostMock(draft.body, draft.tech, draft.post_mode, cover)),
    );
    renderWithProviders(<PostPreview reviewId={review.id} />, {
      reviewRepository,
      coverRepository: createFakeCoverRepository({ [review.id]: [cover] }),
    });
    expect(await screen.findByText(/over the 4096-character message limit/)).toBeVisible();
    expect(screen.getByText(/which needs a cover found online/)).toBeVisible();
  });

  it('describes a post over the limit', async () => {
    renderPreview(makeReview({ id: 'r1', body: body('x'.repeat(1100)), cover_id: 'cover-1' }));

    expect(
      await screen.findByText(
        'The post is 102 characters over the 1024-character caption limit. Shorten it or switch to a text post.',
      ),
    ).toBeVisible();
  });

  it('shows render failures', async () => {
    const repository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    vi.spyOn(repository, 'render').mockRejectedValue(new Error('down'));
    renderWithProviders(<PostPreview reviewId="r1" />, {
      reviewRepository: repository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });

    await waitFor(() => {
      expect(screen.getByText('Could not render the post')).toBeVisible();
    });
  });

  it('renders the post again after a failure', async () => {
    const repository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    vi.spyOn(repository, 'render').mockRejectedValueOnce(new Error('down'));
    renderWithProviders(<PostPreview reviewId="r1" />, {
      reviewRepository: repository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('region', { name: 'Post preview' })).toBeVisible();
    expect(screen.queryByText('Could not render the post')).not.toBeInTheDocument();
  });

  it('updates a shown preview again after a failure', async () => {
    const repository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    const view = renderWithProviders(<PostPreview reviewId="r1" />, {
      reviewRepository: repository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });
    expect(await screen.findByRole('region', { name: 'Post preview' })).toBeVisible();
    vi.spyOn(repository, 'render').mockRejectedValueOnce(new Error('down'));
    await act(() => view.queryClient.refetchQueries({ queryKey: [...reviewKeys.all, 'render'] }));
    expect(await screen.findByText(/Could not update the preview/)).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByText(/Could not update the preview/)).not.toBeInTheDocument();
    });
  });

  it('shows review load failures', async () => {
    renderWithProviders(<PostPreview reviewId="missing" />);

    expect(await screen.findByText('Could not load the review')).toBeVisible();
  });

  it('keeps the preview when a background refetch of the review fails', async () => {
    const reviewRepository = createFakeReviewRepository([makeReview({ id: 'r1' })]);
    const view = renderWithProviders(<PostPreview reviewId="r1" />, {
      reviewRepository,
      coverRepository: createFakeCoverRepository({ r1: [] }),
    });
    expect(await screen.findByRole('region', { name: 'Post preview' })).toBeVisible();
    vi.spyOn(reviewRepository, 'get').mockRejectedValueOnce(new Error('offline'));

    await act(() => view.queryClient.refetchQueries({ queryKey: reviewKeys.detail('r1') }));
    expect(view.queryClient.getQueryState(reviewKeys.detail('r1'))?.status).toBe('error');
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(screen.getByRole('region', { name: 'Post preview' })).toBeVisible();
    expect(screen.queryByText('Could not load the review')).not.toBeInTheDocument();
  });
});
