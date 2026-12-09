import { useRef } from 'react';
import type { ReactNode } from 'react';

import { IconButton, Spinner } from '@/shared/ui';

import { COVER_TYPES } from '../model/use-upload-cover';

import styles from './upload-cover-button.module.css';

export interface UploadCoverButtonProps {
  readonly onFile: (file: File | undefined) => void;
  readonly pending: boolean;
  /** `icon` is the "+" of the viewer header; `dashed` is the empty state. */
  readonly look: 'icon' | 'dashed';
}

/** "Upload cover" button that opens the file picker for an image. */
export function UploadCoverButton({ onFile, pending, look }: UploadCoverButtonProps): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const open = (): void => {
    input.current?.click();
  };
  return (
    <>
      {look === 'icon' ? (
        <IconButton
          label="Upload cover"
          icon="plus"
          size="lg"
          tone="spine"
          disabled={pending}
          onClick={open}
        />
      ) : (
        <button type="button" className={styles.dashed} disabled={pending} onClick={open}>
          {pending && <Spinner label="Uploading cover" size="sm" />}
          Upload cover
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={COVER_TYPES.join(',')}
        className={styles.file}
        aria-label="Cover file"
        tabIndex={-1}
        onChange={(event) => {
          onFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </>
  );
}
