import type { Locator, Page } from '@playwright/test';

import { fakeServer } from './fake-server';
import { expect, test } from './fixtures';

const userSelect = (locator: Locator): Promise<string> =>
  locator.evaluate((element) => getComputedStyle(element).userSelect);

async function openReview(page: Page): Promise<void> {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  await expect(page.getByRole('heading', { name: /Daniel Crommie/ })).toBeVisible();
  const reference = page.getByRole('tab', { name: 'Reference', exact: true });
  if (await reference.isVisible()) {
    await reference.click();
  }
  await expect(page.getByRole('tablist', { name: 'Dossier' })).toBeVisible();
}

async function dragAcross(page: Page, target: Locator): Promise<string> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error('The drag target has no box');
  }
  // Within the first line: the middle of two lines selects nothing.
  const y = box.y + Math.min(box.height / 2, 9);
  await page.mouse.move(box.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, y, { steps: 8 });
  await page.mouse.up();
  return page.evaluate(() => window.getSelection()?.toString() ?? '');
}

const reference = (page: Page): Locator =>
  page.getByRole('tablist', { name: 'Dossier' }).locator('xpath=..');

test('interface text is not selectable and content is', async ({ page }) => {
  await openReview(page);
  const value = reference(page).locator('dd [data-selectable]').first();
  const chip = reference(page).locator('dd > span:not([data-selectable]) > *').first();

  expect(await userSelect(page.getByRole('button').first())).toBe('none');
  expect(await userSelect(page.getByRole('tab', { name: 'Reference', exact: true }))).toBe('none');
  expect(await userSelect(page.getByRole('heading', { name: /Daniel Crommie/ }))).toBe('none');
  expect(await userSelect(value)).toBe('text');
  expect(await userSelect(reference(page).locator('dt').first())).toBe('none');
  expect(await userSelect(chip)).toBe('none');

  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  const preview = page.getByRole('region', { name: 'Post preview' });
  expect(await userSelect(preview.locator('[data-selectable]').first())).toBe('text');
  expect(await userSelect(page.getByRole('textbox', { name: 'Label' }))).toBe('text');
  expect(await userSelect(page.getByRole('textbox', { name: 'Review text' }))).toBe('text');
});

test('dragging selects a reference value but not the review title', async ({ page }) => {
  await openReview(page);
  expect(await dragAcross(page, reference(page).locator('dd [data-selectable]').first())).not.toBe(
    '',
  );

  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  expect(await dragAcross(page, page.getByRole('heading', { name: /Daniel Crommie/ }))).toBe('');
});

test.describe('tags', () => {
  async function openTags(page: Page): Promise<{ add: Locator; added: Locator }> {
    await openReview(page);
    await page.getByRole('tab', { name: /^Tags/ }).click();
    return {
      add: reference(page).getByRole('button', { name: /^Add #/ }),
      added: reference(page).getByRole('button', { name: /added$/ }),
    };
  }

  test('a drag across a tag selects its name without adding it', async ({ page }) => {
    const { add, added } = await openTags(page);
    const tag = add.first();
    const name = (await tag.innerText()).trim();
    const before = await added.count();

    expect(await dragAcross(page, tag)).toContain(name);
    await expect(added).toHaveCount(before);
  });

  test('a click and the keyboard add a tag, also while other text is selected', async ({
    page,
  }) => {
    const { add, added } = await openTags(page);
    const before = await added.count();
    await dragAcross(page, reference(page).locator('dd [data-selectable]').first());

    await add.first().click();
    await expect(added).toHaveCount(before + 1);

    await add.first().focus();
    await page.keyboard.press('Enter');
    await expect(added).toHaveCount(before + 2);

    await add.first().focus();
    await page.keyboard.press('Space');
    await expect(added).toHaveCount(before + 3);
  });

  test('an added tag is disabled, inert, and selectable', async ({ page }) => {
    const { added } = await openTags(page);
    const tag = added.first();
    await expect(tag).toHaveAttribute('aria-disabled', 'true');
    const count = await added.count();

    expect(await dragAcross(page, tag)).not.toBe('');
    // Playwright refuses to click a disabled element.
    await tag.click({ force: true });
    await expect(added).toHaveCount(count);
  });
});

test.describe('toasts', () => {
  test.use({ allowedBrowserErrors: [/^\[error\] (Query|Mutation) failed .*NetworkError/s] });

  test('a toast description can be selected without dismissing the toast', async ({ page }) => {
    const server = await fakeServer(page);
    await openReview(page);
    await server.stop();
    await page.getByRole('button', { name: 'Delete review' }).first().click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    const notifications = page.getByRole('region', { name: 'Notifications' });
    const toast = notifications.getByText('Could not delete the review');
    await expect(toast).toBeVisible();
    const description = notifications.locator('[data-selectable]').last();

    expect(await dragAcross(page, description)).not.toBe('');
    await expect(toast).toBeVisible();
  });
});

test('a field error inside a dialog can be selected', async ({ page }) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: 'New review' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create review' }).click();
  const error = dialog.locator('[data-selectable]').first();
  await expect(error).toBeVisible();

  expect(await dragAcross(page, error)).not.toBe('');
});
