import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { PublicDossier } from '@/entities/dossier';
import { ReaderPanel } from '@/widgets/reader-panel';
import { renderWithProviders } from '@tests/support';
import { createFakeDossierRepository, makeDossier } from '@tests/support/dossier';
import {
  createFakePublishedReviewRepository,
  makePublishedReview,
} from '@tests/support/published-review';

const review = makePublishedReview();

function publicDossier(overrides: Partial<PublicDossier> = {}): PublicDossier {
  const dossier = makeDossier();
  return {
    generated_at: dossier.generated_at,
    identity: dossier.identity,
    tags: dossier.tags,
    texts: dossier.texts,
    credits: dossier.credits,
    relations: dossier.relations,
    review_links: dossier.review_links,
    links: dossier.links,
    ...overrides,
  };
}

function renderPanel(published: Record<string, PublicDossier> = {}, reviews = [review]) {
  renderWithProviders(<ReaderPanel slug="gb-herzsprung" player={<p>Player</p>} />, {
    publishedReviewRepository: createFakePublishedReviewRepository(reviews),
    dossierRepository: createFakeDossierRepository({}, published),
  });
}

describe('ReaderPanel', () => {
  it('shows the cover, which opens fullscreen and closes, over the player', async () => {
    renderPanel();

    expect(await screen.findByText('Player')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Open cover' }));
    const viewer = await screen.findByRole('dialog', { name: 'Cover' });
    expect(within(viewer).getByRole('img', { name: 'Cover of GB — Herzsprung' })).toBeVisible();
    await userEvent.click(within(viewer).getByRole('button', { name: 'Close' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('leaves the player out without albums and shows a missing cover', async () => {
    renderPanel({}, [makePublishedReview({ albums: [], cover: null })]);

    expect(await screen.findByRole('img', { name: 'No cover' })).toBeVisible();
    expect(screen.queryByText('Player')).not.toBeInTheDocument();
  });

  it('shows the reference in tabs with counts and hides empty ones', async () => {
    renderPanel({ 'gb-herzsprung': publicDossier({ credits: [] }) });

    await userEvent.click(await screen.findByRole('tab', { name: 'Reference' }));
    const tabs = await screen.findByRole('tablist', { name: 'Reference' });
    const names = within(tabs)
      .getAllByRole('tab')
      .map((tab) => tab.textContent);
    expect(names[0]).toBe('Overview');
    expect(names).not.toContainEqual(expect.stringMatching(/Credits|Metrics|Errors/));
    expect(screen.getByText('Cold Spring · CSR321CD')).toBeVisible();

    await userEvent.click(within(tabs).getByRole('tab', { name: /^Texts/ }));
    expect(screen.getAllByRole('link', { name: 'Read ↗' }).length).toBeGreaterThan(0);
    await userEvent.click(within(tabs).getByRole('tab', { name: /^Tags/ }));
    expect(screen.getByRole('region', { name: 'Genre' })).toBeVisible();
  });

  it('groups identities by part and combines reference sources without enabling playback', async () => {
    const bundle = makePublishedReview({
      status: 'archive',
      parts: ['First', 'Second', 'Third'].map((title, index) => ({
        part_index: index + 1,
        artist: 'Bundle artist',
        title,
        cover: null,
        year: 2017,
        label: 'Bundle label',
      })),
    });
    const dossier = publicDossier();
    renderWithProviders(<ReaderPanel slug={bundle.slug} player={<p>Player</p>} />, {
      publishedReviewRepository: createFakePublishedReviewRepository([bundle]),
      dossierRepository: createFakeDossierRepository(
        {},
        {},
        {
          [bundle.slug]: [
            { part_index: 1, dossier },
            { part_index: 2, dossier },
            { part_index: 3, dossier: null },
          ],
        },
      ),
    });

    expect(
      await screen.findByRole('heading', { name: 'Part 1: Bundle artist — First' }),
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Part 3: Bundle artist — Third' })).toBeVisible();
    const genre = screen.getByRole('region', { name: 'Genre' });
    expect(within(genre).getAllByText('Dark Ambient')).toHaveLength(1);
    expect(within(genre).getAllByText('4 sources').length).toBeGreaterThan(0);
    expect(screen.queryByText('Player')).not.toBeInTheDocument();
  });

  it('says when the record has no reference data', async () => {
    renderPanel();

    await userEvent.click(await screen.findByRole('tab', { name: 'Reference' }));

    expect(await screen.findByText('No reference data for this record.')).toBeVisible();
  });
});
