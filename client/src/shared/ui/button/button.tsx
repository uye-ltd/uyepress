import { Button as BaseButton } from '@base-ui/react/button';
import type { ComponentProps, ReactNode } from 'react';

import styles from './button.module.css';

export interface ButtonProps extends Omit<ComponentProps<typeof BaseButton>, 'className'> {
  readonly variant?: 'primary' | 'strong' | 'secondary' | 'danger' | 'ghost' | 'spine' | 'dashed';
  readonly size?: 'md' | 'sm';
}

/** Accessible button with the design-system variants. */
export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  ...props
}: ButtonProps): ReactNode {
  return (
    <BaseButton
      {...props}
      type={type}
      data-variant={variant}
      data-size={size}
      className={styles.button}
    />
  );
}
