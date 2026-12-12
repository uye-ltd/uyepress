import { HeadContent, Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';

import { useApplyTheme } from '@/features/toggle-theme';

import styles from './root-layout.module.css';

// Devtools are tree-shaken from production builds.
const Devtools = import.meta.env.DEV ? lazy(() => import('./devtools')) : () => null;

/** Page frame shared by all routes: the site or admin layout fills it with a top bar and content. */
export function RootLayout(): ReactNode {
  useApplyTheme();
  return (
    <div className={styles.shell}>
      {/* React hoists the route's <title> into <head>. */}
      <HeadContent />
      <Outlet />
      <Suspense>
        <Devtools />
      </Suspense>
    </div>
  );
}
