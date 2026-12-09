import { useState } from 'react';
import type { ReactNode } from 'react';

import type { ExtraLink } from '@/entities/review';
import { Cell, IconButton, SectionLabel, Switch, TextField } from '@/shared/ui';

import { validateSourceUrl } from '../model/extra-links';

import styles from './link-slots.module.css';

export interface ExtraSourceCellProps {
  readonly link: ExtraLink;
  readonly disabled: boolean;
  readonly onChange: (change: Partial<ExtraLink>) => void;
  readonly onRemove: () => void;
}

/** Cell of an author-added source; an invalid URL stays local so the draft never carries it. */
export function ExtraSourceCell({
  link,
  disabled,
  onChange,
  onRemove,
}: ExtraSourceCellProps): ReactNode {
  const [typed, setTyped] = useState<string | null>(null);
  const error = typed === null ? undefined : validateSourceUrl(typed);
  return (
    <Cell as="li">
      <div className={styles.head}>
        <span className={styles.name}>
          <SectionLabel>{link.name}</SectionLabel>
        </span>
        <div className={styles.actions}>
          <Switch
            label={`Show ${link.name} link`}
            checked={link.enabled ?? true}
            disabled={disabled}
            onCheckedChange={(enabled) => {
              onChange({ enabled });
            }}
          />
          <IconButton
            label={`Remove ${link.name}`}
            icon="close"
            size="sm"
            disabled={disabled}
            onClick={onRemove}
          />
        </div>
      </div>
      <TextField
        label={`${link.name} URL`}
        type="url"
        inputMode="url"
        value={typed ?? link.url}
        error={error}
        disabled={disabled}
        placeholder="https://"
        hideLabel
        onChange={(url) => {
          setTyped(url);
          if (validateSourceUrl(url) === undefined) {
            onChange({ url: url.trim() });
          }
        }}
        onBlur={() => {
          setTyped(null);
        }}
      />
    </Cell>
  );
}
