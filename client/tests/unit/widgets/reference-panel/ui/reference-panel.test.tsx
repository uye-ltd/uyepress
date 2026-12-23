import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { Dossier } from '@/entities/dossier';
import { reviewKeys } from '@/entities/review';
import type { Review } from '@/entities/review';
import { ReferencePanel } from '@/widgets/reference-panel';
import { renderWithProviders } from '@tests/support';
import { createFakeDossierRepository, makeDossier } from '@tests/support/dossier';
import { createFakeReviewRepository, makeReview, makeTech } from '@tests/support/review';

function renderPanel(review: Review, dossiers: Record<string, Dossier> = { r1: makeDossier() }) {
  const reviewRepository = createFakeReviewRepository([review]);
  const dossierRepository = createFakeDossierRepository(dossiers);
  renderWithProviders(<ReferencePanel reviewId="r1" />, { reviewRepository, dossierRepository });
  return { reviewRepository, dossierRepository };
}

const done = makeReview({ id: 'r1', tech: makeTech({ tags: ['dark_ambient'] }) });

describe('ReferencePanel', () => {
  it('shows a skeleton while the lookup runs', async () => {
    renderPanel(makeReview({ id: 'r1', lookup_status: 'pending' }));

    expect(await screen.findByRole('status', { name: 'Looking up the dossier' })).toBeVisible();
  });

  it('shows a failed lookup with a retry', async () => {
    const { reviewRepository } = renderPanel(
      makeReview({ id: 'r1', lookup_status: 'failed', lookup_error: 'Timed out' }),
    );
    const lookup = vi.spyOn(reviewRepository, 'lookup');

    expect(await screen.findByText('Timed out')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(lookup).toHaveBeenCalledWith('r1');
  });

  it('shows a failed lookup of an archive card without a retry', async () => {
    renderPanel(
      makeReview({
        id: 'r1',
        status: 'archive',
        lookup_status: 'failed',
        lookup_error: 'Timed out',
      }),
    );

    expect(await screen.findByText('Timed out')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('explains a missing dossier of an archive card without a lookup', async () => {
    renderPanel(makeReview({ id: 'r1', status: 'archive' }), {});

    expect(await screen.findByText('No dossier yet.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Look up' })).not.toBeInTheDocument();
  });

  it('shows the identity with sources, discrepancies, and external IDs', async () => {
    renderPanel(done);

    const tabs = await screen.findByRole('tablist', { name: 'Dossier' });
    expect(within(tabs).getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByText('Cold Spring · CSR321CD')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Discrepancies' })).toHaveTextContent('2023-10-13');
    expect(screen.getByRole('region', { name: 'External IDs' })).toHaveTextContent('3210987');
    expect(screen.getAllByRole('link', { name: 'discogs' })[0]).toHaveAttribute('target', '_blank');
  });

  it('adds a tag from the dossier to the tech part', async () => {
    renderPanel(done);

    await userEvent.click(await screen.findByRole('tab', { name: 'Tags 7' }));

    expect(screen.getByRole('region', { name: 'Genre' })).toBeVisible();
    expect(screen.getByRole('button', { name: '#dark_ambient added' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add #space_ambient' }));
    expect(await screen.findByRole('button', { name: '#space_ambient added' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('collapses long texts and lists the other facts', async () => {
    renderPanel(done);

    await userEvent.click(await screen.findByRole('tab', { name: 'Texts 3' }));
    const review = screen.getByRole('article', { name: /Heathen Harvest/ });
    expect(review).toHaveTextContent('8/10');
    await userEvent.click(within(review).getByRole('button', { name: 'Show more' }));
    expect(within(review).getByRole('button', { name: 'Show less' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await userEvent.click(screen.getByRole('tab', { name: 'Credits 2' }));
    expect(screen.getByText('James Plotkin')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Metrics 2' }));
    expect(screen.getByText('12,345')).toBeVisible();
    expect(screen.getByText('4.1 / 5')).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Relations 2' }));
    expect(screen.getByRole('link', { name: 'Lustmord' })).toBeVisible();
    expect(screen.getByText(/Raison d’Être — Black Static/)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Review links 1' }));
    expect(screen.getByRole('link', { name: 'The Quietus' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Links 3' }));
    expect(screen.getByRole('link', { name: 'Bandcamp' })).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Errors 2' }));
    expect(screen.getByText('Cloudflare challenge')).toBeVisible();
    expect(screen.getByText('No match')).toBeVisible();
  });

  it('shows empty tabs for a sparse dossier of an artist', async () => {
    renderPanel(done, {
      r1: {
        generated_at: '2026-01-01T00:00:00Z',
        query: { kind: 'artist', name: 'Lustmord' },
        identity: {
          kind: 'artist',
          name: { value: 'Lustmord', sources: [{ source: 'musicbrainz' }] },
        },
      },
    });

    expect(await screen.findByText('Lustmord')).toBeVisible();
    for (const [tab, text] of [
      ['Tags', 'No tags.'],
      ['Texts', 'No texts.'],
      ['Credits', 'No credits.'],
      ['Metrics', 'No metrics.'],
      ['Relations', 'No relations.'],
      ['Review links', 'No review links.'],
      ['Links', 'No links.'],
      ['Errors', 'Every source answered.'],
    ] as const) {
      await userEvent.click(screen.getByRole('tab', { name: tab }));
      expect(screen.getByText(text)).toBeVisible();
    }
  });

  it('explains a missing dossier and starts a lookup on request', async () => {
    const { reviewRepository } = renderPanel(done, {});
    const lookup = vi.spyOn(reviewRepository, 'lookup').mockRejectedValueOnce(new Error('offline'));
    expect(await screen.findByText('No dossier yet.')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Look up' }));

    expect(lookup).toHaveBeenCalledWith('r1');
    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
  });

  it('retries a dossier that failed to load', async () => {
    const reviewRepository = createFakeReviewRepository([done]);
    const dossierRepository = createFakeDossierRepository({ r1: makeDossier() });
    vi.spyOn(dossierRepository, 'get').mockRejectedValueOnce(new Error('offline'));
    renderWithProviders(<ReferencePanel reviewId="r1" />, { reviewRepository, dossierRepository });

    expect(await screen.findByText('Could not load the dossier')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('tablist', { name: 'Dossier' })).toBeVisible();
    });
  });

  it('renders nothing for a missing review', async () => {
    renderWithProviders(<ReferencePanel reviewId="missing" />);

    await waitFor(() => {
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });

  it('keeps the stored dossier under a running or failed refresh', async () => {
    const stored = makeReview({ id: 'r1', tech_auto: makeTech(), lookup_status: 'running' });
    renderPanel(stored);

    expect(await screen.findByRole('status', { name: 'Looking up the dossier' })).toBeVisible();
    expect(await screen.findByRole('tablist', { name: 'Dossier' })).toBeVisible();
  });

  it('shows the failed refresh above the stored dossier with its retry', async () => {
    const stored = makeReview({
      id: 'r1',
      tech_auto: makeTech(),
      lookup_status: 'failed',
      lookup_error: 'Timed out',
    });
    const { reviewRepository } = renderPanel(stored);
    const lookup = vi.spyOn(reviewRepository, 'lookup');

    expect(await screen.findByText('Timed out')).toBeVisible();
    expect(await screen.findByRole('tablist', { name: 'Dossier' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(lookup).toHaveBeenCalledWith('r1');
  });

  it('keeps the panel when a background refetch of the review fails', async () => {
    const reviewRepository = createFakeReviewRepository([done]);
    const view = renderWithProviders(<ReferencePanel reviewId="r1" />, {
      reviewRepository,
      dossierRepository: createFakeDossierRepository({ r1: makeDossier() }),
    });
    expect(await screen.findByRole('tablist', { name: 'Dossier' })).toBeVisible();
    vi.spyOn(reviewRepository, 'get').mockRejectedValueOnce(new Error('offline'));

    await act(() => view.queryClient.refetchQueries({ queryKey: reviewKeys.detail('r1') }));
    expect(view.queryClient.getQueryState(reviewKeys.detail('r1'))?.status).toBe('error');

    expect(screen.getByRole('tablist', { name: 'Dossier' })).toBeVisible();
  });
});
