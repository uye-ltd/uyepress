import type { ReactNode } from 'react';

import type { LinkSlot, TagSuggestion, TechField, TechPart } from '@/entities/review';
import { Button, Switch, TextField } from '@/shared/ui';

import { differsFromAuto, parseYear, resetField, SERVICE_LABELS } from '../model/tech-fields';

import { TagInput } from './tag-input';

import styles from './tech-part-form.module.css';

export interface TechPartFormProps {
  readonly tech: TechPart;
  /** Values derived from the dossier; `null` until a lookup completes. */
  readonly techAuto: TechPart | null;
  readonly suggestions: readonly TagSuggestion[];
  readonly onChange: (tech: TechPart) => void;
  /** Locks the form, for example while a lookup may still fill it in. */
  readonly disabled?: boolean;
}

const FIELD_NAMES: Record<TechField, string> = {
  artist: 'artist',
  title: 'album',
  year: 'year',
  label: 'label',
  tags: 'hashtags',
  links: 'links',
};

/** Form of the tech part: artist, album, year, label, hashtags, and streaming links. */
export function TechPartForm({
  tech,
  techAuto,
  suggestions,
  onChange,
  disabled = false,
}: TechPartFormProps): ReactNode {
  const resetButton = (field: TechField): ReactNode =>
    techAuto !== null && differsFromAuto(tech, techAuto, field) ? (
      <Button
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={`Reset ${FIELD_NAMES[field]} to dossier value`}
        title="Reset to dossier value"
        onClick={() => {
          onChange(resetField(tech, techAuto, field));
        }}
      >
        Reset
      </Button>
    ) : null;

  const setLink = (index: number, change: Partial<LinkSlot>): void => {
    onChange({
      ...tech,
      links: tech.links.map((slot, other) => (other === index ? { ...slot, ...change } : slot)),
    });
  };

  return (
    <fieldset className={styles.form} disabled={disabled}>
      <legend className={styles.legend}>Tech part</legend>
      <div className={styles.grid}>
        <TextField
          label="Artist"
          value={tech.artist}
          disabled={disabled}
          labelAction={resetButton('artist')}
          onChange={(artist) => {
            onChange({ ...tech, artist });
          }}
        />
        <TextField
          label="Album"
          value={tech.title}
          disabled={disabled}
          labelAction={resetButton('title')}
          onChange={(title) => {
            onChange({ ...tech, title });
          }}
        />
        <TextField
          label="Year"
          inputMode="numeric"
          value={tech.year === null || tech.year === undefined ? '' : String(tech.year)}
          disabled={disabled}
          labelAction={resetButton('year')}
          onChange={(year) => {
            onChange({ ...tech, year: parseYear(year) });
          }}
        />
        <TextField
          label="Label"
          value={tech.label ?? ''}
          disabled={disabled}
          labelAction={resetButton('label')}
          onChange={(label) => {
            onChange({ ...tech, label });
          }}
        />
      </div>
      <TagInput
        tags={tech.tags ?? []}
        suggestions={suggestions}
        disabled={disabled}
        labelAction={resetButton('tags')}
        onChange={(tags) => {
          onChange({ ...tech, tags });
        }}
      />
      <div className={styles.links}>
        <div className={styles.linksHeader}>
          <h3 className={styles.heading}>Links</h3>
          {resetButton('links')}
        </div>
        <ul className={styles.slots}>
          {tech.links.map((slot, index) => (
            <li key={slot.service} className={styles.slot}>
              <Switch
                label={`Show ${SERVICE_LABELS[slot.service]} link`}
                checked={slot.enabled ?? true}
                disabled={disabled}
                onCheckedChange={(enabled) => {
                  setLink(index, { enabled });
                }}
              />
              <TextField
                label={`${SERVICE_LABELS[slot.service]} URL`}
                type="url"
                inputMode="url"
                value={slot.url ?? ''}
                disabled={disabled}
                placeholder={SERVICE_LABELS[slot.service]}
                hideLabel
                onChange={(url) => {
                  setLink(index, { url });
                }}
              />
            </li>
          ))}
        </ul>
      </div>
    </fieldset>
  );
}
