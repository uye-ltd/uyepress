import { APP_NAME } from '../../src/shared/config/app-name.ts';

import { keepReviewIds } from './fake-spotify';
import { expect, test } from './fixtures';

test.use({ signedIn: false });

test('shows the latest published review at home', async ({ page }) => {
  await page.goto('/');

  await expect(
    page.getByRole('heading', { level: 1, name: /GB.*Herzsprung, 2026/s }),
  ).toBeVisible();
  await expect(page).toHaveTitle(APP_NAME);
  const list = page.getByRole('list', { name: 'Review list' });
  await expect(list.getByRole('link').first()).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Admin' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Edit' })).toBeHidden();
  await expect(page.getByRole('region', { name: 'Album player' })).toBeVisible();
});

test('filters the list by a tag and shares the filter in the address', async ({ page }) => {
  await page.goto('/');

  await page
    .getByRole('group', { name: 'Tags', exact: true })
    .getByRole('button', { name: /#jazz/ })
    .click();

  await expect(page).toHaveURL(/tags=jazz/);
  const list = page.getByRole('list', { name: 'Review list' });
  await expect(list.getByRole('link')).toHaveCount(1);
  await expect(list.getByRole('link')).toContainText('Nadia Osei Quartet');

  await page.reload();
  await expect(page.getByRole('group', { name: 'Active filters' })).toContainText('#jazz');
  await expect(list.getByRole('link')).toHaveCount(1);
});

test('opens a review by its slug, with the next one in the list', async ({ page }) => {
  await page.goto('/reviews/soar-soar');

  await expect(
    page.getByRole('heading', { level: 1, name: /Soar.*Efficient Space/s }),
  ).toBeVisible();
  await expect(page).toHaveTitle(`Soar — Soar · ${APP_NAME}`);
  await page
    .getByRole('navigation', { name: 'Previous and next reviews' })
    .getByRole('link', { name: /Mira Vant — Glass Weather →/ })
    .click();
  await expect(page).toHaveURL('/reviews/mira-vant-glass-weather');
  await page.getByRole('tab', { name: 'Reference' }).click();
  await expect(page.getByRole('tablist', { name: 'Reference' })).toBeVisible();
});

test('replaces an old review ID with its slug', async ({ page }) => {
  // The mock reviews are made again on every load; their IDs must not change.
  await keepReviewIds(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The mocks know reviews by their ID too, like the server's old links.
  const id = await page.evaluate(async () => {
    const response = await fetch('/api/v1/public/reviews?q=kammerton');
    const body = (await response.json()) as { items: { id: string }[] };
    return body.items[0]?.id ?? '';
  });

  await page.goto(`/reviews/${id}`);

  await expect(page).toHaveURL('/reviews/gb-kammerton');
  await expect(page.getByRole('heading', { level: 1, name: /Kammerton/ })).toBeVisible();
});

test('shows the About page', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'About' }).click();

  await expect(page.getByRole('heading', { name: 'About' })).toBeVisible();
  await expect(page).toHaveTitle(`About · ${APP_NAME}`);
});

test('stacks the columns and folds the filters on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.goto('/');

  const filters = page.getByRole('button', { name: 'Filters' });
  await expect(filters).toBeVisible();
  const tags = page.getByRole('group', { name: 'Tags', exact: true });
  await expect(tags).toBeHidden();
  await filters.click();
  await expect(tags).toBeVisible();
});
