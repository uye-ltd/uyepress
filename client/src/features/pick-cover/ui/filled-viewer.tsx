import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';
import type { AlbumCaptionProps } from '@/entities/review';
import { IconButton } from '@/shared/ui';

import type { useZoom } from '../model/use-zoom';

import { CoverDetails } from './cover-details';
import { CoverSelect } from './cover-select';
import { CoverStage } from './cover-stage';
import { PageButton } from './page-button';
import { UploadCoverButton } from './upload-cover-button';
import { ZoomControl } from './zoom-control';

import styles from './cover-viewer-body.module.css';

export interface FilledViewerProps {
  readonly reviewId: string;
  readonly cover: Cover;
  /** 0-based position of the cover on display. */
  readonly index: number;
  readonly count: number;
  readonly selectedId: string | null;
  readonly record: AlbumCaptionProps;
  readonly zoom: ReturnType<typeof useZoom>;
  readonly upload: { readonly send: (file: File | undefined) => void; readonly pending: boolean };
  readonly onPage: (step: 1 | -1) => void;
  readonly onClose: () => void;
}

/** The viewer of a cover: counter and upload on the left, close on the right, details and zoom below. */
export function FilledViewer({
  reviewId,
  cover,
  index,
  count,
  selectedId,
  record,
  zoom,
  upload,
  onPage,
  onClose,
}: FilledViewerProps): ReactNode {
  return (
    <>
      <div className={styles.stage}>
        <CoverStage
          key={cover.id}
          cover={cover}
          position={index + 1}
          count={count}
          zoom={zoom.factor}
          zoomed={zoom.zoomed}
          onToggleZoom={zoom.toggle}
        />
      </div>
      {count > 1 && (
        <>
          <div className={styles.previous}>
            <PageButton
              direction="previous"
              onClick={() => {
                onPage(-1);
              }}
            />
          </div>
          <div className={styles.next}>
            <PageButton
              direction="next"
              onClick={() => {
                onPage(1);
              }}
            />
          </div>
        </>
      )}
      <div className={styles.topLeft}>
        <span className={styles.counter}>{`${String(index + 1)} / ${String(count)}`}</span>
        <UploadCoverButton look="icon" pending={upload.pending} onFile={upload.send} />
      </div>
      <div className={styles.topRight}>
        <IconButton label="Close" icon="close" size="lg" tone="spine" onClick={onClose} />
      </div>
      <div className={styles.bottomLeft}>
        <CoverDetails record={record} cover={cover} />
        <CoverSelect reviewId={reviewId} coverId={cover.id} selected={cover.id === selectedId} />
      </div>
      <div className={styles.bottomRight}>
        <ZoomControl
          label={zoom.label}
          canZoomIn={zoom.canZoomIn}
          canZoomOut={zoom.canZoomOut}
          onZoomIn={zoom.zoomIn}
          onZoomOut={zoom.zoomOut}
        />
      </div>
    </>
  );
}
