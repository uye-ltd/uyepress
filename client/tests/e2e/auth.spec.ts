import AxeBuilder from '@axe-core/playwright';

import { expect, test } from './fixtures';

/** `MOCK_ADMIN_PASSWORD` of the browser mocks. */
const MOCK_ADMIN_PASSWORD = 'admin';

test.describe('signed out', () => {
  // The refused password answers 401, which the query client logs as a failed mutation.
  test.use({ signedIn: false, allowedBrowserErrors: [/WrongPasswordError|status of 401/] });

  test('sends admin pages to the sign-in page, then back', async ({ page }) => {
    await page.goto('/admin/settings');

    await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin%2Fsettings/);
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Wrong password');

    await page.getByLabel('Password').fill(MOCK_ADMIN_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL('/admin/settings');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Review list' })).toBeVisible();
  });
});

test.describe('through Keycloak', () => {
  test.use({ signedIn: false });

  test('leaves for the sign-in service, then opens the page asked for', async ({ page }) => {
    await page.goto('/admin/settings');
    await page.getByRole('link', { name: 'Sign in with your account' }).click();

    await expect(page).toHaveURL('/admin/settings');
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  test('explains a failed sign-in and waits for the admin', async ({ page }) => {
    await page.goto('/?login_error=failed');

    await expect(page).toHaveURL('/admin/login?login_error=failed');
    await expect(page.getByRole('alert')).toContainText('Sign-in did not work');
    await expect(page.getByRole('link', { name: 'Sign in with your account' })).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
});

test.describe('with an ended session', () => {
  // Every request of the open workspace is refused until the sign-in.
  test.use({ allowedBrowserErrors: [/status of 401|^\[error\] (?:Query|Mutation) failed/] });

  test('keeps an unsaved edit through the sign-in and saves it', async ({ page }) => {
    // The mock server starts anew with each page load; counted IDs make its reviews the same ones.
    await page.addInitScript(() => {
      let count = 0;
      crypto.randomUUID = () => {
        count += 1;
        return `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`;
      };
    });
    await page.goto('/admin');
    await page
      .getByRole('list', { name: 'Review list' })
      .getByRole('link', { name: /Daniel Crommie/ })
      .click();
    const editor = page.getByRole('textbox', { name: 'Review text' });
    await expect(editor).toBeVisible();
    const address = page.url();
    await page.evaluate(() => {
      sessionStorage.removeItem('uyepress-mock-admin');
    });

    await editor.click();
    await page.keyboard.type('Written after the session ended');
    await expect(page.getByRole('heading', { name: 'Admin sign-in' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in with your account' }).click();

    await expect(page).toHaveURL(address);
    await expect(editor).toHaveText('Written after the session ended');
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  });
});

test('shows Edit and Admin to the admin only, and signs out', async ({ page }) => {
  await page.goto('/reviews/gb-herzsprung');

  await expect(page.getByRole('link', { name: 'Admin' })).toBeVisible();
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/admin\/reviews\/.+/);
  await expect(page.getByRole('heading', { name: /GB.*Herzsprung/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open public page' })).toHaveAttribute(
    'href',
    '/reviews/gb-herzsprung',
  );

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Edit' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Admin' })).toBeHidden();
});
