import type { Locator, Page } from '@playwright/test';

import { fakeServer } from './fake-server';
import { expect, test } from './fixtures';

async function openReview(page: Page): Promise<Locator> {
  await page.goto('/admin');
  await page
    .getByRole('list', { name: 'Review list' })
    .getByRole('link', { name: /Daniel Crommie/ })
    .click();
  const editor = page.getByRole('textbox', { name: 'Review text' });
  await expect(editor).toBeVisible();
  return editor;
}

const saved = (page: Page): Locator => page.getByRole('status').filter({ hasText: /^Saved$/ });
const notSaved = (page: Page): Locator => page.getByRole('alert').filter({ hasText: 'Not saved' });

/** Reads the open review from the mock server as JSON text. */
function readReview(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const id = location.pathname.split('/').at(-1) ?? '';
    const response = await fetch(`/api/v1/reviews/${id}`);
    return response.text();
  });
}

test('fills in the tech part while the author keeps typing', async ({ page }) => {
  await page.goto('/admin');
  const form = page.getByRole('form', { name: 'New review' });
  await form.getByRole('textbox', { name: 'Artist' }).fill('Thomas Köner');
  await form.getByRole('textbox', { name: 'Album' }).fill('Permafrost');
  // A frozen clock keeps the mock lookup running until the test moves it; timers still run.
  const start = Date.now();
  await page.clock.setFixedTime(start);
  await form.getByRole('button', { name: 'Create review' }).click();
  const hint = page.getByText('The tech part fills in when the lookup finishes.');
  const editor = page.getByRole('textbox', { name: 'Review text' });
  const label = page.getByRole('textbox', { name: 'Label' });
  await editor.click();
  await page.keyboard.type('Frozen moving');
  // Leaves the cursor inside the text.
  for (const key of Array<string>(' moving'.length).fill('ArrowLeft')) {
    await page.keyboard.press(key);
  }
  await page.keyboard.type(' drones');
  await expect(hint).toBeVisible();
  await expect(label).toBeDisabled();

  await page.clock.setFixedTime(start + 5000);

  // Never pausing long enough for an autosave.
  let typed = '';
  await expect(async () => {
    await page.keyboard.type('.');
    typed += '.';
    await expect(label).toHaveValue('Cold Spring', { timeout: 50 });
  }).toPass({ intervals: [10], timeout: 15_000 });
  await page.keyboard.type(', barely');
  await expect(hint).toBeHidden();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveText(`Frozen drones${typed}, barely moving`);

  await page.getByRole('textbox', { name: 'Year' }).fill('1999');
  await expect(saved(page)).toBeVisible();
  await expect(label).toHaveValue('Cold Spring');
  await expect(editor).toHaveText(`Frozen drones${typed}, barely moving`);
  expect(JSON.parse(await readReview(page))).toMatchObject({
    tech: {
      year: 1999,
      label: 'Cold Spring',
      tags: ['dark_ambient', 'drone', 'space_ambient', 'electronic'],
    },
  });
});

test.describe('with the server down', () => {
  // The app logs each read that gets no response.
  test.use({ allowedBrowserErrors: [/^\[error\] Query failed .*NetworkError/s] });

  test('keeps the editor and saves by itself when the server is back', async ({ page }) => {
    const server = await fakeServer(page);
    const editor = await openReview(page);
    const mounted = await editor.elementHandle();

    await server.stop();
    await editor.click();
    await page.keyboard.type('Written during an outage');
    await expect(notSaved(page)).toBeVisible();
    await expect(page.getByText(/Could not render the post/)).toBeVisible({ timeout: 15_000 });
    await expect(editor).toBeFocused();
    await page.keyboard.type(', still here');
    await expect(editor).toHaveText('Written during an outage, still here');
    await expect(notSaved(page)).toBeVisible();

    await server.start();

    await expect(saved(page)).toBeVisible({ timeout: 15_000 });
    await expect(notSaved(page)).toBeHidden();
    expect(await readReview(page)).toContain('Written during an outage, still here');
    await expect(editor).toHaveText('Written during an outage, still here');
    expect(await mounted.evaluate((element) => element.isConnected)).toBe(true);
  });

  test('saves at once when the connection returns', async ({ page, context }) => {
    await fakeServer(page);
    const editor = await openReview(page);
    await context.setOffline(true);
    // Only the test moves the timers from here on, so no retry timer fires by itself.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    await editor.click();
    await page.keyboard.type('Written offline');
    await page.clock.runFor(1000);
    await expect(notSaved(page)).toBeVisible();

    await context.setOffline(false);

    await expect(saved(page)).toBeVisible();
    expect(await readReview(page)).toContain('Written offline');
  });

  test('asks before closing a tab with an unsaved edit', async ({ page }) => {
    const server = await fakeServer(page);
    const editor = await openReview(page);
    await server.stop();
    await editor.click();
    await page.keyboard.type('Not saved yet');
    await expect(notSaved(page)).toBeVisible();

    const dialogShown = page.waitForEvent('dialog');
    await page.close({ runBeforeUnload: true });
    const dialog = await dialogShown;
    expect(dialog.type()).toBe('beforeunload');
    await dialog.dismiss();

    expect(page.isClosed()).toBe(false);
    await expect(editor).toHaveText('Not saved yet');
  });
});

test('closes a tab with every edit saved without asking', async ({ page }) => {
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.type());
    void dialog.accept();
  });
  const editor = await openReview(page);
  await editor.click();
  await page.keyboard.type('All saved');
  await expect(saved(page)).toBeVisible();

  const closed = page.waitForEvent('close');
  await page.close({ runBeforeUnload: true });
  await closed;

  expect(dialogs).toEqual([]);
});
