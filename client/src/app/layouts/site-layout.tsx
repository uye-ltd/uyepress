import { Link, Outlet, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useIsAdmin } from '@/entities/session';

import { TopBar } from './top-bar';

import styles from './main.module.css';
import links from './nav-link.module.css';

/** The public site: the top bar with Reviews, About, and Admin for the admin, over the page. */
export function SiteLayout(): ReactNode {
  const admin = useIsAdmin();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const reading = pathname === '/' || pathname.startsWith('/reviews/');
  return (
    <>
      <TopBar home="/">
        <Link
          to="/"
          className={links.link}
          activeOptions={{ exact: true }}
          data-current={reading || undefined}
        >
          Reviews
        </Link>
        <Link to="/about" className={links.link}>
          About
        </Link>
        {admin && (
          <Link to="/admin" className={links.link} data-variant="admin">
            Admin
          </Link>
        )}
      </TopBar>
      <main className={styles.main}>
        <Outlet />
      </main>
    </>
  );
}
