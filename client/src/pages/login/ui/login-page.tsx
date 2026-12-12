import { useNavigate, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { SignInForm } from '@/features/sign-in';
import { Panel } from '@/shared/ui';

import { nextAdminPath } from '../model/search';

import styles from './login-page.module.css';

/** Sign-in of the admin; it then opens the admin page that asked for it. */
export function LoginPage(): ReactNode {
  const { next } = useSearch({ strict: false });
  const navigate = useNavigate();
  return (
    <section className={styles.page} aria-labelledby="login-title">
      <h1 id="login-title" className={styles.title}>
        Admin sign-in
      </h1>
      <Panel label="Sign in">
        <SignInForm
          onSignedIn={() => {
            void navigate({ href: nextAdminPath(next), replace: true });
          }}
        />
      </Panel>
    </section>
  );
}
