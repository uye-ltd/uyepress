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
