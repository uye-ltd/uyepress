import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { CreateReviewDialog, CreateReviewForm } from '@/features/create-review';
import { renderWithProviders } from '@tests/support';
import { createFakeReviewRepository } from '@tests/support/review';

describe('CreateReviewForm', () => {
  it('validates both names', async () => {
    renderWithProviders(<CreateReviewForm onCreated={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));

    expect(await screen.findByText('Enter the artist')).toBeVisible();
    expect(screen.getByText('Enter the album')).toBeVisible();
  });

  it('creates a review with trimmed names and hands it over', async () => {
    const onCreated = vi.fn();
    const repository = createFakeReviewRepository();
    renderWithProviders(<CreateReviewForm onCreated={onCreated} />, {
      reviewRepository: repository,
    });

    await userEvent.type(screen.getByRole('textbox', { name: 'Artist' }), '  Lustmord ');
    await userEvent.type(screen.getByRole('textbox', { name: 'Album' }), 'Heresy');
    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(
        expect.objectContaining({ artist_query: 'Lustmord', album_query: 'Heresy' }),
      );
    });
    expect(screen.getByRole('textbox', { name: 'Artist' })).toHaveValue('');
  });

  it('marks year and label as optional and omits them when empty', async () => {
    const repository = createFakeReviewRepository();
    const create = vi.spyOn(repository, 'create');
    renderWithProviders(<CreateReviewForm onCreated={vi.fn()} />, { reviewRepository: repository });

    expect(screen.getByRole('textbox', { name: 'Year' })).toHaveAccessibleDescription('Optional');
    expect(screen.getByRole('textbox', { name: 'Label' })).toHaveAccessibleDescription('Optional');
    await userEvent.type(screen.getByRole('textbox', { name: 'Artist' }), 'A');
    await userEvent.type(screen.getByRole('textbox', { name: 'Album' }), 'B');
    await userEvent.type(screen.getByRole('textbox', { name: 'Label' }), '   ');
    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({ artist: 'A', album: 'B' });
    });
  });

  it('sends a year and a trimmed label', async () => {
    const repository = createFakeReviewRepository();
    const create = vi.spyOn(repository, 'create');
    renderWithProviders(<CreateReviewForm onCreated={vi.fn()} />, { reviewRepository: repository });

    await userEvent.type(screen.getByRole('textbox', { name: 'Artist' }), 'A');
    await userEvent.type(screen.getByRole('textbox', { name: 'Album' }), 'B');
    await userEvent.type(screen.getByRole('textbox', { name: 'Year' }), '20x19');
    await userEvent.type(screen.getByRole('textbox', { name: 'Label' }), ' Cold Spring ');
    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith({
        artist: 'A',
        album: 'B',
        year: 2019,
        label: 'Cold Spring',
      });
    });
    expect(screen.getByRole('textbox', { name: 'Year' })).toHaveValue('');
  });

  it('refuses an incomplete year', async () => {
    const repository = createFakeReviewRepository();
    const create = vi.spyOn(repository, 'create');
    renderWithProviders(<CreateReviewForm onCreated={vi.fn()} />, { reviewRepository: repository });

    await userEvent.type(screen.getByRole('textbox', { name: 'Artist' }), 'A');
    await userEvent.type(screen.getByRole('textbox', { name: 'Album' }), 'B');
    await userEvent.type(screen.getByRole('textbox', { name: 'Year' }), '199');

    expect(screen.getByText('Enter a year from 1000 to 9999')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));
    expect(create).not.toHaveBeenCalled();
  });

  it('shows a failure inline', async () => {
    const repository = createFakeReviewRepository();
    vi.spyOn(repository, 'create').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<CreateReviewForm onCreated={vi.fn()} />, { reviewRepository: repository });

    await userEvent.type(screen.getByRole('textbox', { name: 'Artist' }), 'A');
    await userEvent.type(screen.getByRole('textbox', { name: 'Album' }), 'B');
    await userEvent.click(screen.getByRole('button', { name: 'Create review' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
  });
});

describe('CreateReviewDialog', () => {
  it('opens the form, creates, and closes', async () => {
    const onCreated = vi.fn();
    renderWithProviders(<CreateReviewDialog onCreated={onCreated} />);

    await userEvent.click(screen.getByRole('button', { name: 'New review' }));
    const dialog = await screen.findByRole('dialog', { name: 'New review' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Artist' }), 'A');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Album' }), 'B');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create review' }));

    await waitFor(() => {
      expect(onCreated).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('closes on cancel', async () => {
    renderWithProviders(<CreateReviewDialog onCreated={vi.fn()} />);

    await userEvent.click(screen.getByRole('button', { name: 'New review' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
