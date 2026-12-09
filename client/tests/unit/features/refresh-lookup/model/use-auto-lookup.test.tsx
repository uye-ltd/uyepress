import { waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Dossier } from '@/entities/dossier';
import { LookupInProgressError } from '@/entities/review';
import type { Review } from '@/entities/review';
import { useAutoLookup } from '@/features/refresh-lookup';
import { renderWithProviders } from '@tests/support';
import { createFakeDossierRepository, makeDossier } from '@tests/support/dossier';
import { createFakeReviewRepository, makeReview } from '@tests/support/review';

const NOW = new Date('2026-06-15T12:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

function dossierFrom(daysAgo: number): Dossier {
  return {
    ...makeDossier(),
    generated_at: new Date(NOW.getTime() - daysAgo * DAY_MS).toISOString(),
  };
}

function Harness({ review }: { readonly review: Review }): ReactNode {
  useAutoLookup(review);
  return null;
}

function setup(reviews: Review[], dossiers: Record<string, Dossier>) {
  const reviewRepository = createFakeReviewRepository(reviews);
  const lookup = vi.spyOn(reviewRepository, 'lookup');
  const view = renderWithProviders(<Harness review={reviews[0]!} />, {
    reviewRepository,
    dossierRepository: createFakeDossierRepository(dossiers),
  });
  return { lookup, ...view };
}

describe('useAutoLookup', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries a failed lookup once', async () => {
    const { lookup } = setup([makeReview({ id: 'r1', lookup_status: 'failed' })], {});

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });
    expect(lookup).toHaveBeenCalledWith('r1');
  });

  it('refreshes a dossier older than seven days', async () => {
    const { lookup } = setup([makeReview({ id: 'r1' })], { r1: dossierFrom(8) });

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });
  });

  it('leaves a fresh dossier alone', async () => {
    const { lookup, queryClient } = setup([makeReview({ id: 'r1' })], { r1: dossierFrom(6) });

    await waitFor(() => {
      expect(queryClient.getQueryState(['dossiers', 'r1'])?.status).toBe('success');
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('does nothing while a lookup is active', async () => {
    const { lookup } = setup([makeReview({ id: 'r1', lookup_status: 'running' })], {
      r1: dossierFrom(30),
    });

    await Promise.resolve();
    expect(lookup).not.toHaveBeenCalled();
  });

  it('does nothing when the dossier is missing or fails to load', async () => {
    const missing = setup([makeReview({ id: 'r1' })], {});
    await waitFor(() => {
      expect(missing.queryClient.getQueryState(['dossiers', 'r1'])?.status).toBe('error');
    });
    expect(missing.lookup).not.toHaveBeenCalled();
  });

  it('asks once per review, however often it is opened again', async () => {
    const reviews = [
      makeReview({ id: 'r1', lookup_status: 'failed' }),
      makeReview({ id: 'r2', lookup_status: 'failed' }),
    ];
    const { lookup, rerender } = setup(reviews, {});
    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });

    rerender(<Harness review={reviews[1]!} />);
    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(2);
    });
    rerender(<Harness review={reviews[0]!} />);
    rerender(<Harness review={reviews[1]!} />);
    await Promise.resolve();

    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('sends one request under StrictMode', async () => {
    const reviewRepository = createFakeReviewRepository([
      makeReview({ id: 'r1', lookup_status: 'failed' }),
    ]);
    const lookup = vi.spyOn(reviewRepository, 'lookup');
    renderWithProviders(
      <StrictMode>
        <Harness review={makeReview({ id: 'r1', lookup_status: 'failed' })} />
      </StrictMode>,
      { reviewRepository },
    );

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('ignores a lookup that is already queued and other failures', async () => {
    const reviewRepository = createFakeReviewRepository([
      makeReview({ id: 'r1', lookup_status: 'failed' }),
      makeReview({ id: 'r2', lookup_status: 'failed' }),
    ]);
    const lookup = vi
      .spyOn(reviewRepository, 'lookup')
      .mockRejectedValueOnce(new LookupInProgressError())
      .mockRejectedValueOnce(new Error('offline'));
    const { rerender } = renderWithProviders(
      <Harness review={makeReview({ id: 'r1', lookup_status: 'failed' })} />,
      { reviewRepository },
    );
    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });
    rerender(<Harness review={makeReview({ id: 'r2', lookup_status: 'failed' })} />);

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(2);
    });
  });
});
