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
import { createNoopLogger, LoggerProvider } from '@/shared/lib/logger';
import type { Logger } from '@/shared/lib/logger';

describe('RouteError', () => {
  it('logs the error and retries the route', async () => {
    const logger: Logger = { ...createNoopLogger(), error: vi.fn() };
    const error = new Error('boom');
    const loader = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    const rootRoute = createRootRoute({ errorComponent: RouteError });
    const pageRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      loader,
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

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    expect(logger.error).toHaveBeenCalledWith('Route failed', { error });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'Loaded' })).toBeVisible();
  });
});
