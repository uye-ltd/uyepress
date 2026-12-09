import type { ReactNode } from 'react';

import type { LinkSlot, TechField, TechPart } from '@/entities/review';
import { Cell, CellGrid, SectionLabel, Switch, TextField } from '@/shared/ui';

import { SERVICE_LABELS } from '../model/tech-fields';

import styles from './link-slots.module.css';

export interface LinkSlotsProps {
  readonly tech: TechPart;
  readonly onChange: (tech: TechPart) => void;
  readonly disabled: boolean;
  readonly resetAction: (field: TechField) => ReactNode;
}

/** One cell per streaming service: a switch to show the link and its URL. */
export function LinkSlots({ tech, onChange, disabled, resetAction }: LinkSlotsProps): ReactNode {
  const setLink = (index: number, change: Partial<LinkSlot>): void => {
    onChange({
      ...tech,
      links: tech.links.map((slot, other) => (other === index ? { ...slot, ...change } : slot)),
    });
  };
  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <SectionLabel>Links</SectionLabel>
        {resetAction('links')}
      </div>
      <CellGrid list>
        {tech.links.map((slot, index) => (
          <Cell key={slot.service} as="li">
            <div className={styles.head}>
              <SectionLabel>{SERVICE_LABELS[slot.service]}</SectionLabel>
              <Switch
                label={`Show ${SERVICE_LABELS[slot.service]} link`}
                checked={slot.enabled ?? true}
                disabled={disabled}
                onCheckedChange={(enabled) => {
                  setLink(index, { enabled });
                }}
              />
            </div>
            <TextField
              label={`${SERVICE_LABELS[slot.service]} URL`}
              type="url"
              inputMode="url"
              value={slot.url ?? ''}
              disabled={disabled}
              placeholder="https://"
              hideLabel
              onChange={(url) => {
                setLink(index, { url });
              }}
            />
          </Cell>
        ))}
      </CellGrid>
    </div>
  );
}
