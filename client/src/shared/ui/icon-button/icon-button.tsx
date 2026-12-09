import { Button as BaseButton } from '@base-ui/react/button';
import type { ComponentProps, ReactNode } from 'react';

import { Icon } from '../icon';
import type { IconName } from '../icon';

import styles from './icon-button.module.css';

export interface IconButtonProps extends Omit<
  ComponentProps<typeof BaseButton>,
  'className' | 'children' | 'aria-label'
> {
  /** Accessible name; also the tooltip. */
  readonly label: string;
  readonly icon: IconName;
  /** `lg` is the 44px target with a large thin icon, for black blocks. */
  readonly size?: 'md' | 'sm' | 'lg';
  /** `spine` is for buttons on a black block. */
  readonly tone?: 'default' | 'spine';
}

/** Square button that shows an icon and is named by `label`. */
export function IconButton({
  label,
  icon,
  size = 'md',
  tone = 'default',
  type = 'button',
  ...props
}: IconButtonProps): ReactNode {
  return (
    <BaseButton
      {...props}
      type={type}
      aria-label={label}
      title={label}
      data-size={size}
      data-tone={tone}
      className={styles.button}
    >
      <Icon name={icon} size={size === 'lg' ? 'lg' : 'sm'} thin={size === 'lg'} />
    </BaseButton>
  );
}
