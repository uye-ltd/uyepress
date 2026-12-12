import { expect, test as base } from '@playwright/test';

/** Playwright `test` that fails on browser console errors and uncaught exceptions (CSP violations included). */
export const test = base.extend<{
  /** Browser errors a test expects; any other error fails it. */
  allowedBrowserErrors: readonly RegExp[];
  failOnBrowserErrors: undefined;
  /** Whether the page starts with the mock admin session (kept in `sessionStorage`). */
  signedIn: boolean;
  signIn: undefined;
}>({
  allowedBrowserErrors: [[], { option: true }],
  signedIn: [true, { option: true }],
  signIn: [
    async ({ page, signedIn }, use) => {
      if (signedIn) {
        await page.addInitScript(() => {
          sessionStorage.setItem('uyepress-mock-admin', 'true');
        });
      }
      await use(undefined);
    },
    { auto: true },
  ],
  failOnBrowserErrors: [
    async ({ page, allowedBrowserErrors }, use) => {
      const errors: string[] = [];
      const record = (text: string): void => {
        if (!allowedBrowserErrors.some((pattern) => pattern.test(text))) {
          errors.push(text);
        }
      };
      page.on('console', (message) => {
        if (message.type() === 'error') {
          record(message.text());
        }
      });
      page.on('pageerror', (error) => {
        record(error.message);
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
