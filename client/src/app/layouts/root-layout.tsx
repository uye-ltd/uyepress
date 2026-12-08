import { HeadContent, Link, Outlet } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import type { ReactNode } from 'react';

import { ThemeSelect, useApplyTheme } from '@/features/toggle-theme';
import { APP_NAME } from '@/shared/config';

import styles from './root-layout.module.css';

// Devtools are tree-shaken from production builds.
const Devtools = import.meta.env.DEV ? lazy(() => import('./devtools')) : () => null;

/** Page frame shared by all routes. */
export function RootLayout(): ReactNode {
  useApplyTheme();
  return (
    <div className={styles.shell}>
      {/* React hoists the route's <title> into <head>. */}
      <HeadContent />
      <header className={styles.header}>
        <nav className={styles.nav} aria-label="Main">
          <Link to="/" className={styles.brand} activeOptions={{ exact: true }}>
            {APP_NAME}
          </Link>
          <Link to="/settings" className={styles.navLink}>
            Settings
          </Link>
        </nav>
        <ThemeSelect />
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      <Suspense>
        <Devtools />
      </Suspense>
    </div>
  );
}
