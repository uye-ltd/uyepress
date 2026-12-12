import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

async function openPlayer(page: Page) {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  return page.getByRole('region', { name: 'Album player' });
}

test('plays a Bandcamp album across tabs and stops when the review changes', async ({ page }) => {
  const player = await openPlayer(page);
  await expect(player.getByText(/Spotify does not accept localhost/)).toBeVisible();
  await player.getByRole('button', { name: 'Bandcamp' }).click();

  // The first mock track lasts four seconds, then the next one starts.
  await player.getByRole('button', { name: /Seven-inch Horizon/ }).click();
  await expect(player.getByRole('slider', { name: 'Seek' })).toHaveAttribute(
    'aria-valuetext',
    '0:02',
  );
  await page.getByRole('tab', { name: 'Reference', exact: true }).click();
  await expect(player).toBeHidden();
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(player.getByRole('button', { name: /Animosity/ })).toHaveAttribute(
    'aria-current',
    'true',
  );

  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Lustmord/ })
    .click();
  await expect(page.getByRole('heading', { name: 'Lustmord Dark Matter' })).toBeVisible();
  await expect(player.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});

test('refreshes the tracks without interrupting what plays', async ({ page }) => {
  const player = await openPlayer(page);
  await player.getByRole('button', { name: 'Bandcamp' }).click();
  await player.getByRole('button', { name: /Second Watch/ }).click();
  await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

  const request = page.waitForRequest(/\/api\/v1\/albums\/tracks\?.*refresh=true/);
  await player.getByRole('button', { name: 'Refresh tracks' }).click();
  await request;

  await expect(player.getByRole('button', { name: 'Refresh tracks' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(player.getByRole('button', { name: /Second Watch/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });

    test('has no detectable accessibility violations while it plays', async ({ page }) => {
      const player = await openPlayer(page);
      await player.getByRole('button', { name: 'Bandcamp' }).click();
      await player.getByRole('button', { name: /Second Watch/ }).click();
      await expect(player.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();

      expect(results.violations).toEqual([]);
    });
  });
}
