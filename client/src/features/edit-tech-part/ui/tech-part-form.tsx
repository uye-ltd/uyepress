import type { ReactNode } from 'react';

import type { TagSuggestion, TechField, TechPart } from '@/entities/review';
import { Button } from '@/shared/ui';

import { differsFromAuto, resetField } from '../model/tech-fields';

import { LinkSlots } from './link-slots';
import { TagInput } from './tag-input';
import { TechFields } from './tech-fields';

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
  const resetAction = (field: TechField): ReactNode =>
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

  return (
    <fieldset className={styles.form} disabled={disabled}>
      <legend className={styles.legend}>Tech part</legend>
      <TechFields tech={tech} disabled={disabled} resetAction={resetAction} onChange={onChange} />
      <TagInput
        tags={tech.tags ?? []}
        suggestions={suggestions}
        disabled={disabled}
        labelAction={resetAction('tags')}
        onChange={(tags) => {
          onChange({ ...tech, tags });
        }}
      />
      <LinkSlots tech={tech} disabled={disabled} resetAction={resetAction} onChange={onChange} />
    </fieldset>
  );
}
