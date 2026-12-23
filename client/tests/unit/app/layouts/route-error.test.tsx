import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RouteError } from '@/app/layouts/route-error';
import { ApiError } from '@/shared/api';
import { createNoopLogger, LoggerProvider } from '@/shared/lib/logger';
import type { Logger } from '@/shared/lib/logger';

/** Opens a page whose loader fails once with `error`. */
function openFailingPage(error: Error): Logger {
  const logger: Logger = { ...createNoopLogger(), error: vi.fn() };
  const rootRoute = createRootRoute({ errorComponent: RouteError });
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    loader: vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined),
    component: () => <h1>Loaded</h1>,
  });
  // React and the router report the loader error to the console before the error component renders.
  vi.mocked(console.error).mockImplementation(() => undefined);
  vi.mocked(console.warn).mockImplementation(() => undefined);
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  render(
    <LoggerProvider value={logger}>
      <RouterProvider router={router} />
    </LoggerProvider>,
  );
  return logger;
}

describe('RouteError', () => {
  it.each([502, 503, 504])('says that a %i passes and the session stays', async (status) => {
    openFailingPage(new ApiError(status, undefined, undefined));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Unavailable for a moment');
    expect(alert).toHaveTextContent('You have not been signed out');
  });

  it('logs the error and retries the route', async () => {
    const error = new Error('boom');
    const logger = openFailingPage(error);

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(logger.error).toHaveBeenCalledWith('Route failed', { error });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Loaded' })).toBeVisible();
  });
});
