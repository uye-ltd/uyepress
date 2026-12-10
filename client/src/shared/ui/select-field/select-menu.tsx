import { Select } from '@base-ui/react/select';
import type { ReactNode } from 'react';

import { Icon } from '../icon';

import styles from './select-field.module.css';

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

/** Button that shows the selection and the menu it opens, inside a Base UI `Select.Root`. */
export function SelectMenu({
  options,
}: {
  readonly options: readonly SelectOption<string>[];
}): ReactNode {
  return (
    <>
      <Select.Trigger className={styles.trigger}>
        <Select.Value className={styles.value} />
        <Icon name="chevronDown" size="sm" />
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className={styles.positioner}
          alignItemWithTrigger={false}
          align="start"
          sideOffset={4}
        >
          <Select.Popup className={styles.popup}>
            <Select.List className={styles.list}>
              {options.map((option) => (
                <Select.Item key={option.value} value={option.value} className={styles.item}>
                  <Select.ItemText className={styles.itemText}>{option.label}</Select.ItemText>
                  <Select.ItemIndicator>
                    <Icon name="check" size="sm" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </>
  );
}
