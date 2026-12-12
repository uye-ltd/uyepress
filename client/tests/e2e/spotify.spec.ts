import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { installFakeSpotify, keepReviewIds, stubSignInForm } from './fake-spotify';
import { expect, test } from './fixtures';

// Spotify does not accept localhost.
test.use({ baseURL: process.env['E2E_BASE_URL'] ?? 'http://127.0.0.1:4173' });

test.beforeEach(async ({ page }) => {
  await keepReviewIds(page);
});

async function openPlayer(page: Page) {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  return page.getByRole('region', { name: 'Album player' });
}

test('connects Spotify, returns to the review, and plays', async ({ page }) => {
  await installFakeSpotify(page);
  const visits = await stubSignInForm(page, { code: 'secret' });
  const player = await openPlayer(page);
  await expect(player.getByText('Sign in to Spotify to play')).toBeVisible();
  await expect(player.getByRole('button', { name: /Seven-inch Horizon/ })).toBeDisabled();
  const review = page.url();

  await player.getByRole('button', { name: 'Connect Spotify' }).click();
  await expect(player.getByRole('slider', { name: 'Seek' })).toBeVisible();
  expect(page.url()).toBe(review);
  expect(visits).toHaveLength(1);
  expect(visits[0]?.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:4173/');

  await player.getByRole('button', { name: /Animosity/ }).click();
  await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(player.getByRole('slider', { name: 'Seek' })).toHaveAttribute(
    'aria-valuetext',
    '0:02',
  );
  await player.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(player.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  await page.reload();
  await expect(player.getByRole('slider', { name: 'Seek' })).toBeVisible();
  expect(visits).toHaveLength(1);
});

test('comes back without access when the user denies it', async ({ page }) => {
  await stubSignInForm(page, { error: 'access_denied' });
  const player = await openPlayer(page);
  const review = page.url();
  await player.getByRole('button', { name: 'Connect Spotify' }).click();

  await expect(player.getByRole('alert')).toHaveText('You did not allow access to Spotify.');
  expect(page.url()).toBe(review);
  await expect(player.getByRole('button', { name: 'Connect Spotify' })).toBeVisible();
});

test('offers Bandcamp when Spotify needs Premium', async ({ page }) => {
  await installFakeSpotify(page, 403);
  await stubSignInForm(page, { code: 'secret' });
  const player = await openPlayer(page);
  await player.getByRole('button', { name: 'Connect Spotify' }).click();
  await player.getByRole('button', { name: /Animosity/ }).click();

  await expect(player.getByRole('alert')).toHaveText('Spotify Premium is required.');
  await player.getByRole('button', { name: 'Switch to Bandcamp' }).click();
  await expect(player.getByRole('slider', { name: 'Seek' })).toBeVisible();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('has no detectable accessibility violations before the sign-in', async ({ page }) => {
      const player = await openPlayer(page);
      await expect(player.getByRole('button', { name: 'Connect Spotify' })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();

      expect(results.violations).toEqual([]);
    });
  });
}
