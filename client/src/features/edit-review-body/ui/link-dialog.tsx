import { useState } from 'react';
import type { ReactNode } from 'react';

import { Button, Dialog, TextField } from '@/shared/ui';

import { isAllowedLink, normalizeLink } from '../model/body';

import styles from './link-dialog.module.css';

export interface LinkDialogProps {
  readonly open: boolean;
  /** URL of the link at the cursor, if there is one. */
  readonly initialUrl: string;
  readonly onSubmit: (url: string) => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}

/** Dialog that asks for a link URL; an empty URL removes the link. */
export function LinkDialog({
  open,
  initialUrl,
  onSubmit,
  onRemove,
  onClose,
}: LinkDialogProps): ReactNode {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
      title={initialUrl === '' ? 'Add link' : 'Edit link'}
    >
      {open && (
        <LinkForm
          initialUrl={initialUrl}
          onSubmit={onSubmit}
          onRemove={onRemove}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

function LinkForm({
  initialUrl,
  onSubmit,
  onRemove,
  onClose,
}: Omit<LinkDialogProps, 'open'>): ReactNode {
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState<string | undefined>(undefined);
  return (
    <form
      className={styles.form}
      aria-label="Link"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (url.trim() === '') {
          onRemove();
          return;
        }
        const href = normalizeLink(url);
        if (!isAllowedLink(href)) {
          setError('Use an http, https, or tg link');
          return;
        }
        onSubmit(href);
      }}
    >
      <TextField
        label="URL"
        type="url"
        inputMode="url"
        value={url}
        onChange={(next) => {
          setUrl(next);
          setError(undefined);
        }}
        error={error}
        placeholder="https://"
      />
      <div className={styles.actions}>
        {initialUrl !== '' && (
          <Button variant="secondary" onClick={onRemove}>
            Remove link
          </Button>
        )}
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Apply</Button>
      </div>
    </form>
  );
}
