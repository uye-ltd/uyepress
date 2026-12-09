import { expect, test } from './fixtures';

test('sets up a channel, previews a review, and publishes and updates it', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Add channel', exact: true }).click();
  const channelForm = page.getByRole('form', { name: 'New channel' });
  await channelForm.getByRole('textbox', { name: 'Title' }).fill('Review channel');
  await channelForm.getByRole('textbox', { name: 'Chat ID' }).fill('@review_channel');
  await channelForm.getByRole('button', { name: 'Add channel' }).click();
  await page.getByRole('button', { name: 'Check Review channel' }).click();
  await expect(page.getByText(/The bot can post to Review channel/)).toBeVisible();

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link').first().click();
  const reviewForm = page.getByRole('form', { name: 'New review' });
  await reviewForm.getByRole('textbox', { name: 'Artist' }).fill('Thomas Köner');
  await reviewForm.getByRole('textbox', { name: 'Album' }).fill('Permafrost');
  await reviewForm.getByRole('button', { name: 'Create review' }).click();

  // The mock lookup adds two covers and selects the first; choose the second one.
  await page.getByRole('button', { name: 'Open covers' }).click();
  const viewer = page.getByRole('dialog', { name: 'Covers' });
  await viewer.getByRole('button', { name: 'Next cover' }).click();
  await expect(viewer.getByText('Discogs')).toBeVisible();
  await viewer.getByRole('checkbox', { name: 'Use this cover' }).click();
  await expect(viewer.getByRole('checkbox', { name: 'Use this cover' })).toBeChecked();
  await viewer.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).toBeHidden();
  const editor = page.getByRole('textbox', { name: 'Review text' });
  await editor.click();
  await page.getByRole('button', { name: 'Italic', exact: true }).click();
  await page.keyboard.type('Frozen drones');
  const preview = page.getByRole('region', { name: 'Post preview' });
  await expect(preview.locator('em')).toHaveText('Frozen drones');
  await expect(preview.getByLabel(/Post length \d+ of 1024 characters/)).toBeVisible();

  const publishing = page.getByRole('region', { name: 'Publishing' });
  await publishing.getByRole('button', { name: 'Test send' }).click();
  await page
    .getByRole('dialog', { name: 'Send a test post' })
    .getByRole('button', { name: 'Send test' })
    .click();
  await expect(page.getByText('Test sent to Review channel')).toBeVisible();

  await publishing.getByRole('button', { name: 'Schedule', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Schedule the post' })
    .getByRole('button', { name: 'Schedule', exact: true })
    .click();
  await expect(publishing.getByText(/Scheduled for.+in Review channel/)).toBeVisible();
  await publishing.getByRole('button', { name: 'Publish now' }).click();
  await expect(publishing.getByRole('link', { name: 'View the post' })).toHaveAttribute(
    'href',
    /^https:\/\/t.me\/review_channel\//,
  );

  await editor.fill('Frozen drones, barely moving');
  await publishing.getByRole('button', { name: 'Update post' }).click();
  await expect(publishing.getByText(/Edited.+in Review channel/)).toBeVisible();
  await expect(publishing.getByRole('button', { name: 'Update post' })).toBeDisabled();
});
