import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';

import { channelQueries } from '@/entities/channel';
import { reviewQueries } from '@/entities/review';
import { HomePage } from '@/pages/home';
import { NotFoundPage } from '@/pages/not-found';
import { APP_NAME } from '@/shared/config';
import { Spinner } from '@/shared/ui';

import type { AppDependencies } from '../composition/dependencies';
import { RootLayout } from '../layouts/root-layout';
import { RouteError } from '../layouts/route-error';
import { WorkspaceLayout } from '../layouts/workspace-layout';

/** `head` option that sets the document title; the deepest matched route wins. */
const title = (page?: string) => () => ({
  meta: [{ title: page === undefined ? APP_NAME : `${page} · ${APP_NAME}` }],
});

/** Values available to route loaders and `beforeLoad`: the application dependencies. */
export type RouterContext = AppDependencies;

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  errorComponent: RouteError,
  // Shown for `notFound()` thrown by loaders; unknown URLs match `notFoundRoute` below.
  notFoundComponent: NotFoundPage,
  head: title(),
});

// Pathless layout: the review sidebar and draft saver stay mounted while switching reviews.
const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'workspace',
  component: WorkspaceLayout,
});

const homeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/',
  component: HomePage,
});

const reviewRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/reviews/$reviewId',
  head: title('Review'),
  // Starts the request in parallel with the page chunk; the editor shows errors itself.
  loader: async ({ context, params }) => {
    await context.queryClient
      .query(reviewQueries.detail(context.reviewRepository, params.reviewId))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/review'), 'ReviewPage'),
});

const settingsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: '/settings',
  head: title('Settings'),
  loader: async ({ context }) => {
    await context.queryClient
      .query(channelQueries.list(context.channelRepository))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/settings'), 'SettingsPage'),
});

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  head: title('Page not found'),
  component: NotFoundPage,
});

const routeTree = rootRoute.addChildren([
  workspaceRoute.addChildren([homeRoute, reviewRoute, settingsRoute]),
  notFoundRoute,
]);

/** Creates the application router; tests pass a memory history. */
export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    defaultPreload: 'intent',
    defaultPendingComponent: () => <Spinner label="Loading page" />,
    scrollRestoration: true,
    ...(history === undefined ? {} : { history }),
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
