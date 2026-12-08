import AxeBuilder from '@axe-core/playwright';

import { expect, test } from './fixtures';

test('creates a review, edits it, and keeps the text across review switches', async ({ page }) => {
  await page.goto('/');
  const form = page.getByRole('form', { name: 'New review' });
  await form.getByRole('textbox', { name: 'Artist' }).fill('Thomas Köner');
  await form.getByRole('textbox', { name: 'Album' }).fill('Permafrost');
  await form.getByRole('button', { name: 'Create review' }).click();

  await expect(page.getByRole('heading', { name: 'Thomas Köner — Permafrost' })).toBeVisible();
  await expect(page).toHaveURL(/\/reviews\/.+/);
  const reviewUrl = page.url();

  // The mock lookup finishes after two seconds and fills in the dossier and tech part.
  await page.getByRole('tab', { name: 'Reference', exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Dossier' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('textbox', { name: 'Label' })).toHaveValue('Cold Spring');

  const editor = page.getByRole('textbox', { name: 'Review text' });
  await editor.click();
  await page.keyboard.type('Frozen drones, ');
  await page.getByRole('button', { name: 'Italic' }).click();
  await page.keyboard.type('barely moving');
  await expect(editor.locator('em')).toHaveText('barely moving');

  // Switch away before the debounced save fires, then come back.
  const sidebar = page.getByRole('list', { name: 'Review list' });
  await sidebar.getByRole('link', { name: /Lustmord/ }).click();
  await expect(page.getByRole('heading', { name: 'Lustmord — Dark Matter' })).toBeVisible();
  await sidebar.getByRole('link', { name: /Thomas Köner/ }).click();

  await expect(page).toHaveURL(reviewUrl);
  await expect(editor).toHaveText('Frozen drones, barely moving');
  await expect(editor.locator('em')).toHaveText('barely moving');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
});

test('has no detectable accessibility violations on a review', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  await page.getByRole('tab', { name: 'Reference', exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Dossier' })).toBeVisible();

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
    .analyze();

  expect(results.violations).toEqual([]);
});
