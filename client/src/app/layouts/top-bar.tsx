import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { ThemeSelect } from '@/features/toggle-theme';
import { APP_NAME } from '@/shared/config';

import styles from './top-bar.module.css';

export interface TopBarProps {
  /** Where the name of the site leads. */
  readonly home: '/' | '/admin';
  /** Links after the name. */
  readonly children: ReactNode;
  /** Actions before the theme switch. */
  readonly actions?: ReactNode;
}

/** The bar above every page: the site name, navigation, actions, and the theme switch. */
export function TopBar({ home, children, actions }: TopBarProps): ReactNode {
  return (
    <header className={styles.header}>
      <nav className={styles.nav} aria-label="Main">
        <Link to={home} className={styles.brand} activeOptions={{ exact: true }}>
          {APP_NAME}
        </Link>
        {children}
      </nav>
      <div className={styles.actions}>
        {actions}
        <ThemeSelect />
      </div>
    </header>
  );
}
