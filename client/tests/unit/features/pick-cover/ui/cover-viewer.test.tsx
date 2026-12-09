import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { coverQueries, useCoverRepository } from '@/entities/cover';
import { reviewQueries, useReviewRepository } from '@/entities/review';
import { CoverViewer } from '@/features/pick-cover';
import { renderWithProviders } from '@tests/support';
import { createFakeCoverRepository, makeCover } from '@tests/support/cover';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const record = { artist: 'Daniel Crommie', album: 'Animosity', year: 1988, label: 'New Weave' };

function Harness({ onOpenChange }: { readonly onOpenChange: (open: boolean) => void }) {
  const covers = useQuery(coverQueries.list(useCoverRepository(), 'r1'));
  const review = useQuery(reviewQueries.detail(useReviewRepository(), 'r1'));
  if (covers.data === undefined || review.data === undefined) {
    return null;
  }
  return (
    <CoverViewer
      open
      onOpenChange={onOpenChange}
      reviewId="r1"
      covers={covers.data}
      selectedId={review.data.cover_id}
      record={record}
    />
  );
}

const threeCovers = () => [
  makeCover({ id: 'c1', source: 'bandcamp' }),
  makeCover({ id: 'c2', source: 'discogs', width: 600, height: 600, source_format: 'PNG' }),
  makeCover({ id: 'c3', origin: 'upload', source: 'a.png', source_format: null }),
];

function setup(covers = threeCovers(), coverId: string | null = 'c1') {
  const reviewRepository = createFakeReviewRepository([
    makeReview({ id: 'r1', cover_id: coverId }),
  ]);
  const coverRepository = createFakeCoverRepository({ r1: covers });
  const onOpenChange = vi.fn();
  const view = renderWithProviders(<Harness onOpenChange={onOpenChange} />, {
    reviewRepository,
    coverRepository,
  });
  return { reviewRepository, coverRepository, onOpenChange, ...view };
}

const dialog = () => screen.findByRole('dialog', { name: 'Covers' });

describe('CoverViewer', () => {
  it('opens on the selected cover with its details and the counter', async () => {
    setup(threeCovers(), 'c2');

    const viewer = await dialog();

    expect(within(viewer).getByText('2 / 3')).toBeVisible();
    expect(within(viewer).getByText('Discogs')).toBeVisible();
    expect(within(viewer).getByText('600 × 600')).toBeVisible();
    expect(within(viewer).getByText('PNG')).toBeVisible();
    expect(within(viewer).getByRole('checkbox', { name: 'Use this cover' })).toBeChecked();
    expect(within(viewer).getByRole('img', { name: 'Cover 2 of 3' })).toBeVisible();
    expect(within(viewer).getByText('Animosity, 1988')).toBeVisible();
  });

  it('pages cyclically with the arrows, hides an unknown format, and resets the zoom', async () => {
    setup();
    const viewer = await dialog();
    const zoom = within(viewer).getByRole('group', { name: 'Zoom' });

    await userEvent.click(within(viewer).getByRole('button', { name: 'Previous cover' }));
    expect(within(viewer).getByText('3 / 3')).toBeVisible();
    expect(within(viewer).getByText('Upload')).toBeVisible();
    expect(within(viewer).queryByText('Format')).not.toBeInTheDocument();

    await userEvent.click(within(zoom).getByRole('button', { name: 'Zoom in' }));
    expect(within(zoom).getByText('1.1x')).toBeVisible();
    await userEvent.click(within(viewer).getByRole('button', { name: 'Next cover' }));

    expect(within(viewer).getByText('1 / 3')).toBeVisible();
    expect(within(zoom).getByText('1.0x')).toBeVisible();
    expect(within(viewer).getByText('JPEG')).toBeVisible();
  });

  it('is driven from the keyboard', async () => {
    setup();
    const viewer = await dialog();
    const zoom = within(viewer).getByRole('group', { name: 'Zoom' });

    await userEvent.keyboard('{ArrowRight}');
    expect(within(viewer).getByText('2 / 3')).toBeVisible();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(within(viewer).getByText('3 / 3')).toBeVisible();
    await userEvent.keyboard('+=');
    expect(within(zoom).getByText('1.2x')).toBeVisible();
    await userEvent.keyboard('-');
    expect(within(zoom).getByText('1.1x')).toBeVisible();
    await userEvent.keyboard('{Control>}-{/Control}');
    expect(within(zoom).getByText('1.1x')).toBeVisible();
  });

  it('zooms with the strip within 1.0x and 4.0x and toggles by clicking the image', async () => {
    setup();
    const viewer = await dialog();
    const zoom = within(viewer).getByRole('group', { name: 'Zoom' });

    expect(within(zoom).getByRole('button', { name: 'Zoom out' })).toBeDisabled();
    await userEvent.click(within(viewer).getByRole('button', { name: 'Zoom cover' }));
    expect(within(zoom).getByText('2.0x')).toBeVisible();
    for (let step = 0; step < 20; step += 1) {
      fireEvent.click(within(zoom).getByRole('button', { name: 'Zoom in' }));
    }
    expect(within(zoom).getByText('4.0x')).toBeVisible();
    expect(within(zoom).getByRole('button', { name: 'Zoom in' })).toBeDisabled();
    await userEvent.click(within(viewer).getByRole('button', { name: 'Zoom cover' }));
    expect(within(zoom).getByText('1.0x')).toBeVisible();
  });

  it('does not treat a drag as a click', async () => {
    setup();
    const viewer = await dialog();
    const image = within(viewer).getByRole('button', { name: 'Zoom cover' });

    fireEvent.pointerDown(image, { clientX: 100, clientY: 100, button: 0, pointerType: 'mouse' });
    fireEvent.pointerMove(image, { clientX: 140, clientY: 100, pointerType: 'mouse' });
    fireEvent.pointerUp(image);
    fireEvent.click(image);
    expect(within(viewer).getByText('1.0x')).toBeVisible();

    fireEvent.pointerDown(image, { clientX: 100, clientY: 100, button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(image);
    fireEvent.click(image);
    expect(within(viewer).getByText('2.0x')).toBeVisible();
    fireEvent.pointerLeave(image);
  });

  it('hides the arrows with fewer than two covers', async () => {
    setup([makeCover({ id: 'c1' })]);
    const viewer = await dialog();

    expect(within(viewer).getByText('1 / 1')).toBeVisible();
    expect(within(viewer).queryByRole('button', { name: 'Next cover' })).not.toBeInTheDocument();
    expect(
      within(viewer).queryByRole('button', { name: 'Previous cover' }),
    ).not.toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(viewer).getByText('1 / 1')).toBeVisible();
  });

  it('selects the shown cover, and the choice cannot be undone', async () => {
    const { reviewRepository } = setup();
    const update = vi.spyOn(reviewRepository, 'update');
    const viewer = await dialog();
    const choice = within(viewer).getByRole('checkbox', { name: 'Use this cover' });
    expect(choice).toBeChecked();

    await userEvent.click(choice);
    expect(update).not.toHaveBeenCalled();
    expect(choice).toBeChecked();

    await userEvent.keyboard('{ArrowRight}');
    expect(choice).not.toBeChecked();
    await userEvent.click(choice);

    expect(update).toHaveBeenCalledWith('r1', { cover_id: 'c2' });
    await waitFor(() => {
      expect(choice).toBeChecked();
    });
  });

  it('reports a failure to select', async () => {
    const { reviewRepository } = setup();
    vi.spyOn(reviewRepository, 'update').mockRejectedValueOnce(new Error('offline'));
    const viewer = await dialog();

    await userEvent.keyboard('{ArrowRight}');
    await userEvent.click(within(viewer).getByRole('checkbox', { name: 'Use this cover' }));

    expect((await screen.findAllByText('Could not select the cover'))[0]).toBeVisible();
  });

  it('uploads a chosen image and shows it', async () => {
    const { coverRepository } = setup();
    const upload = vi.spyOn(coverRepository, 'upload');
    const viewer = await dialog();

    await userEvent.upload(
      within(viewer).getByLabelText('Cover file'),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );

    expect(await within(viewer).findByText('4 / 4')).toBeVisible();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('opens the file picker from the plus button', async () => {
    setup();
    const viewer = await dialog();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');

    await userEvent.click(within(viewer).getByRole('button', { name: 'Upload cover' }));

    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it('accepts a dropped image, shows the drop state, and rejects other files', async () => {
    const { coverRepository } = setup();
    const upload = vi.spyOn(coverRepository, 'upload');
    const viewer = await dialog();
    const zone = within(viewer).getByRole('group', { name: 'Zoom' });
    const files = (list: File[]) => ({ dataTransfer: { files: list, types: ['Files'] } });

    fireEvent.dragOver(zone, files([]));
    expect(screen.getByText('Drop an image to upload it')).toBeInTheDocument();
    fireEvent.dragLeave(zone, { relatedTarget: null });
    expect(screen.queryByText('Drop an image to upload it')).not.toBeInTheDocument();

    fireEvent.dragOver(zone, { dataTransfer: { files: [], types: [] } });
    expect(screen.queryByText('Drop an image to upload it')).not.toBeInTheDocument();

    fireEvent.drop(zone, files([new File(['x'], 'a.txt', { type: 'text/plain' })]));
    expect((await screen.findAllByText('Choose a JPEG, PNG, or WebP image'))[0]).toBeVisible();
    expect(upload).not.toHaveBeenCalled();

    fireEvent.drop(zone, files([new File(['x'], 'a.jpg', { type: 'image/jpeg' })]));
    expect(await within(viewer).findByText('4 / 4')).toBeVisible();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('reports a failed upload', async () => {
    const { coverRepository } = setup();
    vi.spyOn(coverRepository, 'upload').mockRejectedValueOnce(new Error('offline'));
    const viewer = await dialog();

    await userEvent.upload(
      within(viewer).getByLabelText('Cover file'),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );

    expect((await screen.findAllByText('Could not upload the cover'))[0]).toBeVisible();
  });

  it('shows an empty state with an upload button, and uploads into it', async () => {
    setup([], null);
    const viewer = await dialog();

    expect(within(viewer).queryByText(/ \/ /)).not.toBeInTheDocument();
    expect(within(viewer).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(viewer).getByText('Animosity, 1988')).toBeVisible();
    expect(within(viewer).getByRole('button', { name: 'Upload cover' })).toBeVisible();

    await userEvent.upload(
      within(viewer).getByLabelText('Cover file'),
      new File(['x'], 'a.png', { type: 'image/png' }),
    );

    expect(await within(viewer).findByText('1 / 1')).toBeVisible();
    expect(within(viewer).getByRole('checkbox', { name: 'Use this cover' })).toBeVisible();
  });

  it('closes with the close button and with Escape', async () => {
    const { onOpenChange } = setup();
    const viewer = await dialog();

    await userEvent.click(within(viewer).getByRole('button', { name: 'Close' }));
    await userEvent.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onOpenChange.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('does not page while typing in a field', async () => {
    setup();
    const viewer = await dialog();
    const field = document.createElement('input');
    viewer.append(field);

    await userEvent.type(field, '{ArrowRight}-');

    expect(within(viewer).getByText('1 / 3')).toBeVisible();
    expect(within(viewer).getByText('1.0x')).toBeVisible();
    field.remove();
  });
});
