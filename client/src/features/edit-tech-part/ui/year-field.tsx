import { useState } from 'react';
import type { ReactNode } from 'react';

import { TextField } from '@/shared/ui';

import { parseYear, sanitizeYearText, validateYear } from '../model/tech-fields';

export interface YearFieldProps {
  readonly year: number | null | undefined;
  readonly onChange: (year: number | null) => void;
  readonly disabled: boolean;
  readonly labelAction: ReactNode;
}

/** Year input whose incomplete text stays local, so the draft only ever carries a valid year. */
export function YearField({ year, onChange, disabled, labelAction }: YearFieldProps): ReactNode {
  const current = year ?? null;
  const [typed, setTyped] = useState<{
    readonly text: string;
    readonly base: number | null;
  } | null>(null);
  // A year set from outside (reset, lookup) replaces the text typed against an older one.
  const text = typed !== null && typed.base === current ? typed.text : null;
  return (
    <TextField
      label="Year"
      inputMode="numeric"
      value={text ?? (current === null ? '' : String(current))}
      error={text === null ? undefined : validateYear(text)}
      disabled={disabled}
      labelAction={labelAction}
      onChange={(next) => {
        const clean = sanitizeYearText(next);
        setTyped({ text: clean, base: current });
        if (validateYear(clean) === undefined) {
          onChange(parseYear(clean));
        }
      }}
      onBlur={() => {
        setTyped(null);
      }}
    />
  );
}
