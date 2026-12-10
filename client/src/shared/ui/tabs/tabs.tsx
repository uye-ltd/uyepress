import { Tabs as BaseTabs } from '@base-ui/react/tabs';
import type { ReactNode } from 'react';

import styles from './tabs.module.css';

export interface TabItem {
  readonly value: string;
  readonly label: ReactNode;
  readonly content: ReactNode;
}

export interface TabsProps {
  /** Folder tabs on a line, or small underlined tabs inside a panel. */
  readonly variant?: 'primary' | 'secondary';
  /** The panels reach the edges of the parent and fit in its height; they pad and scroll themselves. */
  readonly fill?: boolean;
  /** Accessible name of the tab list. */
  readonly label: string;
  readonly items: readonly TabItem[];
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onValueChange?: (value: string) => void;
}

/** Tab list with one panel per item; arrow keys move between tabs. */
export function Tabs({
  label,
  items,
  variant = 'primary',
  fill = false,
  value,
  defaultValue,
  onValueChange,
}: TabsProps): ReactNode {
  return (
    <BaseTabs.Root
      className={styles.root}
      {...(value === undefined ? {} : { value })}
      defaultValue={defaultValue ?? items[0]?.value}
      onValueChange={(next: unknown) => {
        if (typeof next === 'string') {
          onValueChange?.(next);
        }
      }}
    >
      <BaseTabs.List
        className={styles.list}
        data-variant={variant}
        data-fill={fill || undefined}
        aria-label={label}
      >
        {items.map((item) => (
          <BaseTabs.Tab
            key={item.value}
            value={item.value}
            data-variant={variant}
            className={styles.tab}
          >
            {item.label}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      {items.map((item) => (
        <BaseTabs.Panel
          key={item.value}
          value={item.value}
          className={styles.panel}
          data-fill={fill || undefined}
          // What scrolls in a filling panel takes the focus itself.
          {...(fill ? { tabIndex: -1 } : {})}
        >
          {item.content}
        </BaseTabs.Panel>
      ))}
    </BaseTabs.Root>
  );
}
