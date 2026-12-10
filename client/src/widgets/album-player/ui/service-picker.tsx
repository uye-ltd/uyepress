import type { ReactNode } from 'react';

import type { AlbumService } from '@/entities/playback';
import { SectionLabel, SegmentedControl } from '@/shared/ui';

import { SERVICE_NAMES } from '../model/album-links';

import styles from './service-picker.module.css';

export interface ServicePickerProps {
  readonly service: AlbumService;
  /** Services the review has a link to. */
  readonly services: readonly AlbumService[];
  readonly onSelect: (service: AlbumService) => void;
}

/** Choice of the service, or its name when there is only one. */
export function ServicePicker({ service, services, onSelect }: ServicePickerProps): ReactNode {
  return (
    <div className={styles.picker}>
      {services.length > 1 ? (
        <SegmentedControl
          label="Service"
          stretch
          value={service}
          options={services.map((value) => ({ value, label: SERVICE_NAMES[value] }))}
          onValueChange={onSelect}
        />
      ) : (
        <SectionLabel>{SERVICE_NAMES[service]}</SectionLabel>
      )}
    </div>
  );
}
