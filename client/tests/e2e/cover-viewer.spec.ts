import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

async function openViewer(page: Page) {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  await page.getByRole('button', { name: 'Open covers' }).click();
  const viewer = page.getByRole('dialog', { name: 'Covers' });
  await expect(viewer).toBeVisible();
  return viewer;
}

test('pages the covers cyclically and zooms', async ({ page }) => {
  const viewer = await openViewer(page);
  await expect(viewer.getByText('1 / 2')).toBeVisible();

  await viewer.getByRole('button', { name: 'Next cover' }).click();
  await expect(viewer.getByText('2 / 2')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('1 / 2')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(viewer.getByText('2 / 2')).toBeVisible();

  const zoom = viewer.getByRole('group', { name: 'Zoom' });
  await zoom.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom.getByText('1.1x')).toBeVisible();
  await page.keyboard.press('+');
  await expect(zoom.getByText('1.2x')).toBeVisible();
  await viewer.getByRole('button', { name: 'Zoom cover' }).click();
  await expect(zoom.getByText('1.0x')).toBeVisible();
  await viewer.getByRole('button', { name: 'Zoom cover' }).click();
  await expect(zoom.getByText('2.0x')).toBeVisible();
  await viewer.getByRole('button', { name: 'Previous cover' }).click();
  await expect(zoom.getByText('1.0x')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`has no detectable accessibility violations in the cover viewer, ${scheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const viewer = await openViewer(page);
    await expect(viewer.getByRole('button', { name: 'Current cover' })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();

    expect(results.violations).toEqual([]);
  });
}
