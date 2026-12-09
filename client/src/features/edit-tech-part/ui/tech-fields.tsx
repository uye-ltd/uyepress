import type { ReactNode } from 'react';

import type { TechField, TechPart } from '@/entities/review';
import { Cell, CellGrid, TextField } from '@/shared/ui';

import { parseYear } from '../model/tech-fields';

export interface TechFieldsProps {
  readonly tech: TechPart;
  readonly onChange: (tech: TechPart) => void;
  readonly disabled: boolean;
  /** Reset button of a field, or nothing while it matches the dossier. */
  readonly resetAction: (field: TechField) => ReactNode;
}

/** Artist, album, year, and label in a ruled row of cells. */
export function TechFields({ tech, onChange, disabled, resetAction }: TechFieldsProps): ReactNode {
  return (
    <CellGrid layout="quad">
      <Cell>
        <TextField
          label="Artist"
          value={tech.artist}
          disabled={disabled}
          labelAction={resetAction('artist')}
          onChange={(artist) => {
            onChange({ ...tech, artist });
          }}
        />
      </Cell>
      <Cell>
        <TextField
          label="Album"
          value={tech.title}
          disabled={disabled}
          labelAction={resetAction('title')}
          onChange={(title) => {
            onChange({ ...tech, title });
          }}
        />
      </Cell>
      <Cell>
        <TextField
          label="Year"
          inputMode="numeric"
          value={tech.year === null || tech.year === undefined ? '' : String(tech.year)}
          disabled={disabled}
          labelAction={resetAction('year')}
          onChange={(year) => {
            onChange({ ...tech, year: parseYear(year) });
          }}
        />
      </Cell>
      <Cell>
        <TextField
          label="Label"
          value={tech.label ?? ''}
          disabled={disabled}
          labelAction={resetAction('label')}
          onChange={(label) => {
            onChange({ ...tech, label });
          }}
        />
      </Cell>
    </CellGrid>
  );
}
