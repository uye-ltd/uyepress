import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import type { ExtraLink } from '@/entities/review';
import { Button, TextField } from '@/shared/ui';

import { validateSourceName, validateSourceUrl } from '../model/extra-links';

import styles from './add-source-form.module.css';

export interface AddSourceFormProps {
  readonly existing: readonly ExtraLink[];
  readonly onAdd: (name: string, url: string) => void;
  readonly onCancel: () => void;
}

/** Inline form for a new source; it is a group, not a `<form>`, so it never submits the page. */
export function AddSourceForm({ existing, onAdd, onCancel }: AddSourceFormProps): ReactNode {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [errors, setErrors] = useState<{ name?: string; url?: string }>({});
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    root.current?.querySelector('input')?.focus();
  }, []);

  const submit = (): void => {
    const next = { name: validateSourceName(name, existing), url: validateSourceUrl(url) };
    setErrors({
      ...(next.name === undefined ? {} : { name: next.name }),
      ...(next.url === undefined ? {} : { url: next.url }),
    });
    if (next.name === undefined && next.url === undefined) {
      onAdd(name, url);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div ref={root} role="group" aria-label="New source" className={styles.form}>
      <div className={styles.name}>
        <TextField
          label="Name"
          value={name}
          error={errors.name}
          placeholder="Source name"
          onChange={(value) => {
            setName(value);
            setErrors(({ url: urlError }) => (urlError === undefined ? {} : { url: urlError }));
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className={styles.url}>
        <TextField
          label="URL"
          type="url"
          inputMode="url"
          value={url}
          error={errors.url}
          placeholder="https://"
          onChange={(value) => {
            setUrl(value);
            setErrors(({ name: nameError }) =>
              nameError === undefined ? {} : { name: nameError },
            );
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={submit}>Add</Button>
      </div>
    </div>
  );
}
