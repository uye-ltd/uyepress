import type { ReactNode } from 'react';

import type { AlbumCaptionProps } from '@/entities/review';
import { IconButton } from '@/shared/ui';

import { CoverDetails } from './cover-details';
import { UploadCoverButton } from './upload-cover-button';

import styles from './cover-viewer-body.module.css';

export interface EmptyViewerProps {
  readonly record: AlbumCaptionProps;
  readonly upload: { readonly send: (file: File | undefined) => void; readonly pending: boolean };
  readonly onClose: () => void;
}

/** A viewer of a review without covers: a dashed upload button in place of the image. */
export function EmptyViewer({ record, upload, onClose }: EmptyViewerProps): ReactNode {
  return (
    <>
      <div className={styles.empty}>
        <UploadCoverButton look="dashed" pending={upload.pending} onFile={upload.send} />
      </div>
      <div className={styles.topRight}>
        <IconButton label="Close" icon="close" size="lg" tone="spine" onClick={onClose} />
      </div>
      <div className={styles.bottomLeft}>
        <CoverDetails record={record} cover={null} />
      </div>
    </>
  );
}
