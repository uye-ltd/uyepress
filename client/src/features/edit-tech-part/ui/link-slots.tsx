import { useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import type { ExtraLink, LinkSlot, TechField, TechPart } from '@/entities/review';
import { Button, Cell, CellGrid, SectionLabel, Switch, TextField } from '@/shared/ui';

import { appendSource, MAX_EXTRA_LINKS } from '../model/extra-links';
import { MAX_SLOT_URL_LENGTH } from '../model/limits';
import { SERVICE_LABELS } from '../model/tech-fields';

import { AddSourceForm } from './add-source-form';
import { ExtraSourceCell } from './extra-source-cell';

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
  const extras = tech.extra_links ?? [];
  const setExtra = (index: number, change: Partial<ExtraLink>): void => {
    onChange({
      ...tech,
      extra_links: extras.map((link, other) => (other === index ? { ...link, ...change } : link)),
    });
  };
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const reasonId = useId();
  const full = extras.length >= MAX_EXTRA_LINKS;
  const closeForm = (): void => {
    setAdding(false);
    // The form unmounts after this handler, so focus the trigger on the next frame.
    requestAnimationFrame(() => addButton.current?.focus());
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
              maxLength={MAX_SLOT_URL_LENGTH}
              disabled={disabled}
              placeholder="https://"
              hideLabel
              onChange={(url) => {
                setLink(index, { url });
              }}
            />
          </Cell>
        ))}
        {extras.map((link, index) => (
          <ExtraSourceCell
            key={link.name}
            link={link}
            disabled={disabled}
            onChange={(change) => {
              setExtra(index, change);
            }}
            onRemove={() => {
              onChange({ ...tech, extra_links: extras.filter((_, other) => other !== index) });
            }}
          />
        ))}
        <Cell as="li">
          <Button
            ref={addButton}
            variant="dashed"
            disabled={disabled || full}
            aria-expanded={adding}
            {...(full ? { 'aria-describedby': reasonId } : {})}
            onClick={() => {
              setAdding((open) => !open);
            }}
          >
            Add source
          </Button>
          {full && (
            <span id={reasonId} className={styles.reason}>
              Up to {MAX_EXTRA_LINKS} extra sources
            </span>
          )}
        </Cell>
      </CellGrid>
      {adding && !full && (
        <AddSourceForm
          existing={extras}
          onAdd={(name, url) => {
            onChange({ ...tech, extra_links: appendSource(extras, name, url) });
            closeForm();
          }}
          onCancel={closeForm}
        />
      )}
    </div>
  );
}
