import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

test('creates a review, edits it, and keeps the text across review switches', async ({ page }) => {
  await page.goto('/admin');
  const form = page.getByRole('form', { name: 'New review' });
  await form.getByRole('textbox', { name: 'Artist' }).fill('Thomas Köner');
  await form.getByRole('textbox', { name: 'Album' }).fill('Permafrost');
  await form.getByRole('button', { name: 'Create review' }).click();

  await expect(page.getByRole('heading', { name: 'Thomas Köner Permafrost' })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/reviews\/.+/);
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
  await expect(page.getByRole('heading', { name: 'Lustmord Dark Matter' })).toBeVisible();
  await sidebar.getByRole('link', { name: /Thomas Köner/ }).click();

  await expect(page).toHaveURL(reviewUrl);
  await expect(editor).toHaveText('Frozen drones, barely moving');
  await expect(editor.locator('em')).toHaveText('barely moving');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
});

test('creates a review with a year and label that the lookup keeps', async ({ page }) => {
  await page.goto('/admin');
  const form = page.getByRole('form', { name: 'New review' });
  await form.getByRole('textbox', { name: 'Artist' }).fill('Thomas Köner');
  await form.getByRole('textbox', { name: 'Album' }).fill('Permafrost');
  await form.getByRole('textbox', { name: 'Year' }).fill('199');
  await expect(form.getByText('Enter a year from 1000 to 9999')).toBeVisible();
  await form.getByRole('textbox', { name: 'Year' }).fill('1993');
  await form.getByRole('textbox', { name: 'Label' }).fill('Barooni');
  await form.getByRole('button', { name: 'Create review' }).click();

  await expect(page.getByRole('heading', { name: 'Thomas Köner Permafrost' })).toBeVisible();
  await page.getByRole('tab', { name: 'Reference', exact: true }).click();
  await expect(page.getByRole('tablist', { name: 'Dossier' })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('textbox', { name: 'Year' })).toHaveValue('1993');
  await expect(page.getByRole('textbox', { name: 'Label' })).toHaveValue('Barooni');
});

test('has no detectable accessibility violations on a review', async ({ page }) => {
  await page.goto('/admin');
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

test('adds a custom source and shows it in the post preview', async ({ page }) => {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  await page.getByRole('button', { name: 'Add source' }).click();
  const form = page.getByRole('group', { name: 'New source' });
  await expect(form.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await form.getByRole('textbox', { name: 'Name' }).fill('Discogs');
  await form.getByRole('textbox', { name: 'URL' }).fill('https://www.discogs.com/release/1');
  await form.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(page.getByRole('button', { name: 'Add source' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Remove Discogs' })).toBeVisible();
  const preview = page.getByRole('region', { name: 'Post preview' });
  await expect(preview.getByText('Discogs')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
});

async function openDanielCrommie(page: Page): Promise<void> {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  await expect(page.getByRole('heading', { name: /Daniel Crommie/ })).toBeVisible();
}

test.describe('dark theme', () => {
  test.use({ colorScheme: 'dark' });

  test('has no detectable accessibility violations on a review', async ({ page }) => {
    await openDanielCrommie(page);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();

    expect(results.violations).toEqual([]);
  });

  test('has no detectable accessibility violations on the Reference tab', async ({ page }) => {
    await openDanielCrommie(page);
    await page.getByRole('tab', { name: 'Reference', exact: true }).click();
    await expect(page.getByRole('tablist', { name: 'Dossier' })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();

    expect(results.violations).toEqual([]);
  });
});

test('the review page does not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openDanielCrommie(page);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  expect(overflow).toBeLessThanOrEqual(0);
});

test('wraps a word longer than the line in the review text', async ({ page }) => {
  await openDanielCrommie(page);
  const editor = page.getByRole('textbox', { name: 'Review text' });
  const width = () => editor.evaluate((element) => element.getBoundingClientRect().width);
  const initialWidth = await width();
  const word = 'w'.repeat(300);

  await editor.fill(word);

  await expect(editor).toHaveText(word);
  expect(await width()).toBe(initialWidth);
  const overflow = await editor.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
