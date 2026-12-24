import { Link, Outlet, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { useSession } from '@/entities/session';
import { SignOutButton } from '@/features/sign-out';

import { PublicPageLink } from './public-page-link';
import { TopBar } from './top-bar';
import { useSignInOnUnauthorized } from './use-sign-in-on-unauthorized';
import { WorkspaceLayout } from './workspace-layout';

import styles from './main.module.css';
import links from './nav-link.module.css';

/** The admin: its top bar over the review workspace; a lost session leads to the sign-in page. */
export function AdminLayout(): ReactNode {
  const navigate = useNavigate();
  const session = useSession();
  useSignInOnUnauthorized();
  return (
    <>
      <TopBar
        home="/admin"
        actions={
          <>
            <PublicPageLink />
            {session.data?.keycloak === true && (
              <SignOutButton
                onSignedOut={() => {
                  void navigate({ to: '/' });
                }}
              />
            )}
          </>
        }
      >
        <Link to="/admin/settings" className={links.link}>
          Settings
        </Link>
      </TopBar>
      <main className={styles.main}>
        <WorkspaceLayout>
          <Outlet />
        </WorkspaceLayout>
      </main>
    </>
  );
}
