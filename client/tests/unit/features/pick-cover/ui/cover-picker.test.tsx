import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { reviewKeys } from '@/entities/review';
import type { Review } from '@/entities/review';
import { CoverPicker } from '@/features/pick-cover';
import { renderWithProviders } from '@tests/support';
import { createFakeCoverRepository, makeCover } from '@tests/support/cover';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const review = makeReview({ id: 'r1', cover_id: 'c1' });

function setup(
  covers = [
    makeCover({ id: 'c1' }),
    makeCover({ id: 'c2', source: 'discogs', width: 600, height: 600 }),
  ],
) {
  const reviewRepository = createFakeReviewRepository([review]);
  const coverRepository = createFakeCoverRepository({ r1: covers });
  const view = renderWithProviders(<CoverPicker reviewId="r1" selectedId="c1" />, {
    reviewRepository,
    coverRepository,
  });
  return { reviewRepository, coverRepository, ...view };
}

describe('CoverPicker', () => {
  it('lists candidates with source and size and selects another one', async () => {
    const { reviewRepository, queryClient } = setup();
    const update = vi.spyOn(reviewRepository, 'update');

    const gallery = await screen.findByRole('list', { name: 'Cover candidates' });
    expect(
      within(gallery).getByRole('button', { name: 'Use cover: bandcamp, 1200×1200' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(
      within(gallery).getByRole('button', { name: 'Use cover: bandcamp, 1200×1200' }),
    );
    expect(update).not.toHaveBeenCalled();

    await userEvent.click(
      within(gallery).getByRole('button', { name: 'Use cover: discogs, 600×600' }),
    );

    await waitFor(() => {
      expect(queryClient.getQueryData<Review>(reviewKeys.detail('r1'))?.cover_id).toBe('c2');
    });
    expect(update).toHaveBeenCalledWith('r1', { cover_id: 'c2' });
  });

  it('uploads a chosen image and rejects other files', async () => {
    const { coverRepository } = setup([]);
    const upload = vi.spyOn(coverRepository, 'upload');
    expect(await screen.findByText(/No covers yet/)).toBeVisible();

    await userEvent.upload(
      screen.getByLabelText(/Upload cover/),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );

    expect(
      await screen.findByRole('button', { name: 'Use cover: Upload, 1000×1000' }),
    ).toBeVisible();
    expect(upload).toHaveBeenCalledTimes(1);

    fireEvent.drop(screen.getByRole('region', { name: 'Cover' }), {
      dataTransfer: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] },
    });
    expect((await screen.findAllByText('Choose a JPEG, PNG, or WebP image'))[0]).toBeVisible();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('accepts a dropped image', async () => {
    const { coverRepository } = setup([]);
    const upload = vi.spyOn(coverRepository, 'upload');
    const zone = await screen.findByRole('region', { name: 'Cover' });

    fireEvent.dragOver(zone);
    fireEvent.dragLeave(zone);
    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    });

    await waitFor(() => {
      expect(upload).toHaveBeenCalledTimes(1);
    });
  });

  it('reports failures', async () => {
    const { reviewRepository, coverRepository } = setup();
    vi.spyOn(reviewRepository, 'update').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(coverRepository, 'upload').mockRejectedValueOnce(new Error('offline'));

    await userEvent.click(
      await screen.findByRole('button', { name: 'Use cover: discogs, 600×600' }),
    );
    expect((await screen.findAllByText('Could not select the cover'))[0]).toBeVisible();

    await userEvent.upload(
      screen.getByLabelText(/Upload cover/),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );
    expect((await screen.findAllByText('Could not upload the cover'))[0]).toBeVisible();
  });

  it('shows a failure to load covers', async () => {
    renderWithProviders(<CoverPicker reviewId="missing" selectedId={null} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load covers');
  });
});
