import { Tooltip as BaseTooltip } from '@base-ui/react/tooltip';
import type { ReactElement, ReactNode } from 'react';

import styles from './tooltip.module.css';

export interface TooltipProps {
  readonly content: ReactNode;
  /** The element that shows the tooltip on hover and focus; it keeps its own accessible name. */
  readonly children: ReactElement;
}

/** Short hint shown next to a control on hover and keyboard focus. */
export function Tooltip({ content, children }: TooltipProps): ReactNode {
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner sideOffset={6} className={styles.positioner}>
          <BaseTooltip.Popup className={styles.popup}>{content}</BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

/** Shares hover delays between the tooltips inside it. */
export function TooltipProvider({ children }: { readonly children: ReactNode }): ReactNode {
  return <BaseTooltip.Provider delay={400}>{children}</BaseTooltip.Provider>;
}
