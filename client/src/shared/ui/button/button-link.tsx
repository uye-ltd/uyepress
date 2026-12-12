import { useRender } from '@base-ui/react/use-render';
import type { ReactElement, ReactNode } from 'react';

import type { ButtonProps } from './button';

import styles from './button.module.css';

export interface ButtonLinkProps {
  readonly variant?: ButtonProps['variant'];
  readonly size?: ButtonProps['size'];
  /** The link to draw, such as `<a href>` or a router link; it keeps the link role. */
  readonly render: ReactElement;
  readonly children: ReactNode;
}

/** A link that looks like a button, for actions that open another page. */
export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  render,
  children,
}: ButtonLinkProps): ReactNode {
  return useRender({
    render,
    props: { className: styles.button, 'data-variant': variant, 'data-size': size, children },
  });
}
