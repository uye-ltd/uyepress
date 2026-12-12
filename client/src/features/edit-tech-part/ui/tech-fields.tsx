import type { ReactNode } from 'react';

import type { TechField, TechPart } from '@/entities/review';
import { MAX_TEXT_LENGTH } from '@/entities/review';
import { Cell, CellGrid, TextField } from '@/shared/ui';

import { YearField } from './year-field';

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
          maxLength={MAX_TEXT_LENGTH}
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
          maxLength={MAX_TEXT_LENGTH}
          disabled={disabled}
          labelAction={resetAction('title')}
          onChange={(title) => {
            onChange({ ...tech, title });
          }}
        />
      </Cell>
      <Cell>
        <YearField
          year={tech.year}
          disabled={disabled}
          labelAction={resetAction('year')}
          onChange={(year) => {
            onChange({ ...tech, year });
          }}
        />
      </Cell>
      <Cell>
        <TextField
          label="Label"
          value={tech.label ?? ''}
          maxLength={MAX_TEXT_LENGTH}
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
