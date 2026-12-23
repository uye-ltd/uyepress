import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';

import { channelQueries } from '@/entities/channel';
import { publishedReviewQueries } from '@/entities/published-review';
import { reviewQueries } from '@/entities/review';
import { sessionQueries } from '@/entities/session';
import { HomePage } from '@/pages/home';
import { loginErrorSchema, loginSearchSchema, nextAdminPath } from '@/pages/login';
import { NotFoundPage } from '@/pages/not-found';
import { ReaderPage, readerSearchSchema } from '@/pages/reader';
import { APP_NAME } from '@/shared/config';
import { Spinner } from '@/shared/ui';

import type { AppDependencies } from '../composition/dependencies';
import { AdminLayout } from '../layouts/admin-layout';
import { RootLayout } from '../layouts/root-layout';
import { RouteError } from '../layouts/route-error';
import { SiteLayout } from '../layouts/site-layout';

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

// Pathless layout of the public site: its top bar over the page.
const siteRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'site',
  component: SiteLayout,
});

// Pathless: the reader stays mounted, with its list and filters, while reviews switch.
const readerRoute = createRoute({
  getParentRoute: () => siteRoute,
  id: 'reader',
  validateSearch: readerSearchSchema,
  component: ReaderPage,
});

const homeRoute = createRoute({
  getParentRoute: () => readerRoute,
  path: '/',
  validateSearch: loginErrorSchema,
  // The gateway returns here when a sign-in failed.
  beforeLoad: ({ search }) => {
    if (search.login_error !== undefined) {
      redirect({
        to: '/admin/login',
        search: { login_error: search.login_error },
        replace: true,
        throw: true,
      });
    }
  },
});

const reviewRoute = createRoute({
  getParentRoute: () => readerRoute,
  path: '/reviews/$slug',
  // Starts the request before the reader renders; the reader shows errors itself.
  loader: ({ context, params }) =>
    context.queryClient
      .query(publishedReviewQueries.detail(context.publishedReviewRepository, params.slug))
      .catch(() => undefined),
  head: ({ loaderData }) =>
    title(loaderData === undefined ? 'Review' : `${loaderData.artist} — ${loaderData.title}`)(),
});

const aboutRoute = createRoute({
  getParentRoute: () => siteRoute,
  path: '/about',
  head: title('About'),
  component: lazyRouteComponent(() => import('@/pages/about'), 'AboutPage'),
});

const loginRoute = createRoute({
  getParentRoute: () => siteRoute,
  path: '/admin/login',
  validateSearch: loginSearchSchema,
  head: title('Sign in'),
  // A signed-in admin goes straight on.
  beforeLoad: async ({ context, search }) => {
    const session = await context.queryClient
      .query(sessionQueries.me(context.sessionRepository))
      .catch(() => null);
    if (session?.admin === true) {
      redirect({ href: nextAdminPath(search.next), replace: true, throw: true });
    }
  },
  component: lazyRouteComponent(() => import('@/pages/login'), 'LoginPage'),
});

// Where the gateway signs in; the browser gets here only when no gateway answers the address.
const gatewayRoute = createRoute({
  getParentRoute: () => siteRoute,
  path: '/auth/$',
  validateSearch: loginSearchSchema,
  beforeLoad: ({ search }) => {
    redirect({
      to: '/admin/login',
      search: { next: search.next, login_error: 'unavailable' },
      replace: true,
      throw: true,
    });
  },
});

const notFoundRoute = createRoute({
  getParentRoute: () => siteRoute,
  path: '$',
  head: title('Page not found'),
  component: NotFoundPage,
});

// The workspace; it asks the admin to sign in first, then returns to the page asked for.
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  head: title('Admin'),
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.query(sessionQueries.me(context.sessionRepository));
    if (!session.admin) {
      redirect({
        to: '/admin/login',
        search: { next: location.href },
        replace: true,
        throw: true,
      });
    }
  },
  component: AdminLayout,
});

const adminHomeRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/',
  component: HomePage,
});

const adminReviewRoute = createRoute({
  getParentRoute: () => adminRoute,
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

const adminSettingsRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: '/settings',
  head: title('Settings'),
  loader: async ({ context }) => {
    await context.queryClient
      .query(channelQueries.list(context.channelRepository))
      .catch(() => undefined);
  },
  component: lazyRouteComponent(() => import('@/pages/settings'), 'SettingsPage'),
});

const routeTree = rootRoute.addChildren([
  siteRoute.addChildren([
    readerRoute.addChildren([homeRoute, reviewRoute]),
    aboutRoute,
    loginRoute,
    gatewayRoute,
    notFoundRoute,
  ]),
  adminRoute.addChildren([adminHomeRoute, adminReviewRoute, adminSettingsRoute]),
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
