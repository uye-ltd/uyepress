import { useRef } from 'react';
import type { ReactNode } from 'react';

import { Icon, Spinner } from '@/shared/ui';

import { COVER_TYPES } from '../model/use-upload-cover';

import styles from './upload-cover-button.module.css';

export interface UploadCoverButtonProps {
  readonly onFile: (file: File | undefined) => void;
  readonly pending: boolean;
  /** `tile` is the last square of the grid of covers; `wide` is the empty state. */
  readonly look: 'tile' | 'wide';
}

/** "Upload cover" button that opens the file picker for an image. */
export function UploadCoverButton({ onFile, pending, look }: UploadCoverButtonProps): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  const open = (): void => {
    input.current?.click();
  };
  return (
    <>
      <button
        type="button"
        className={styles.button}
        data-look={look}
        disabled={pending}
        onClick={open}
      >
        {pending ? (
          <Spinner label="Uploading cover" size="sm" />
        ) : (
          look === 'tile' && <Icon name="plus" size="lg" thin />
        )}
        Upload cover
      </button>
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
