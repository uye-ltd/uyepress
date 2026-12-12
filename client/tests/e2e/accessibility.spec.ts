import AxeBuilder from '@axe-core/playwright';

import { expect, test } from './fixtures';

for (const path of [
  '/',
  '/reviews/gb-herzsprung',
  '/about',
  '/admin/login',
  '/missing',
  '/admin',
  '/admin/settings',
]) {
  test(`has no detectable accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();

    expect(results.violations).toEqual([]);
  });
}

for (const path of ['/', '/admin']) {
  test(`has no violations in dark mode on ${path}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

    expect(results.violations).toEqual([]);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no violations with a status switched off in the ${colorScheme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto('/admin');
    await page.getByRole('button', { name: /^Draft/ }).click();
    await expect(page.getByRole('button', { name: /^Draft/, pressed: false })).toBeVisible();

    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();

    expect(results.violations).toEqual([]);
  });
}
