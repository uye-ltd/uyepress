import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { renderWithProviders } from './providers';
import type { TestDependencies } from './providers';

/**
 * Renders `component` at each of `paths` in a memory router that starts at `initial`; any other
 * address shows `Other page`.
 */
export function renderWithRouter(
  component: () => ReactNode,
  {
    paths,
    initial,
    ...dependencies
  }: { paths: readonly string[]; initial: string } & TestDependencies,
): { history: RouterHistory } {
  const root = createRootRoute();
  const routes = paths.map((path) => createRoute({ getParentRoute: () => root, path, component }));
  const other = createRoute({
    getParentRoute: () => root,
    path: '$',
    component: () => <p>Other page</p>,
  });
  const history = createMemoryHistory({ initialEntries: [initial] });
  const router = createRouter({ routeTree: root.addChildren([...routes, other]), history });
  renderWithProviders(<RouterProvider router={router} />, dependencies);
  return { history };
}
