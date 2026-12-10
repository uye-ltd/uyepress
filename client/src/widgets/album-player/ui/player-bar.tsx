import type { ReactNode } from 'react';

import { ServicePicker } from './service-picker';
import type { ServicePickerProps } from './service-picker';
import { Transport } from './transport';
import type { TransportProps } from './transport';

import styles from './player-row.module.css';

/** Transport buttons beside the service, or above it in a narrow player. */
export function PlayerBar({
  service,
  services,
  onSelect,
  ...transport
}: ServicePickerProps & TransportProps): ReactNode {
  return (
    <div className={styles.row}>
      <Transport {...transport} />
      <ServicePicker service={service} services={services} onSelect={onSelect} />
    </div>
  );
}
