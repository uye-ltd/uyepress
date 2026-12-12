import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';
import type { AlbumCaptionProps } from '@/entities/review';
import { IconButton } from '@/shared/ui';

import type { useZoom } from '../model/use-zoom';

import { CoverDetails } from './cover-details';
import { CoverGrid } from './cover-grid';
import { CoverSelect } from './cover-select';
import { CoverStage } from './cover-stage';
import { UploadCoverButton } from './upload-cover-button';
import { ZoomControl } from './zoom-control';

import styles from './cover-viewer-body.module.css';

export interface FilledViewerProps {
  readonly reviewId: string;
  readonly covers: readonly Cover[];
  /** The cover on display. */
  readonly cover: Cover;
  /** 0-based position of the cover on display. */
  readonly index: number;
  readonly selectedId: string | null;
  readonly record: AlbumCaptionProps;
  readonly zoom: ReturnType<typeof useZoom>;
  readonly upload: { readonly send: (file: File | undefined) => void; readonly pending: boolean };
  readonly onPage: (step: 1 | -1) => void;
  readonly onShow: (id: string) => void;
  readonly onClose: () => void;
}

/** The viewer of a cover: paging and close, the cover, its controls, and the grid of all covers. */
export function FilledViewer({
  reviewId,
  covers,
  cover,
  index,
  selectedId,
  record,
  zoom,
  upload,
  onPage,
  onShow,
  onClose,
}: FilledViewerProps): ReactNode {
  const count = covers.length;
  return (
    <>
      <div className={styles.header}>
        <div className={styles.pager}>
          {count > 1 && (
            <IconButton
              label="Previous cover"
              icon="chevronLeft"
              size="lg"
              onClick={() => {
                onPage(-1);
              }}
            />
          )}
          <span className={styles.counter}>{`${String(index + 1)} / ${String(count)}`}</span>
          {count > 1 && (
            <IconButton
              label="Next cover"
              icon="chevronRight"
              size="lg"
              onClick={() => {
                onPage(1);
              }}
            />
          )}
        </div>
        <IconButton label="Close" icon="close" size="lg" onClick={onClose} />
      </div>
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
      <div className={styles.details}>
        <CoverDetails record={record}>
          <CoverSelect reviewId={reviewId} coverId={cover.id} selected={cover.id === selectedId} />
          <ZoomControl
            label={zoom.label}
            canZoomIn={zoom.canZoomIn}
            canZoomOut={zoom.canZoomOut}
            onZoomIn={zoom.zoomIn}
            onZoomOut={zoom.zoomOut}
          />
        </CoverDetails>
      </div>
      <div className={styles.covers}>
        <CoverGrid
          covers={covers}
          shownId={cover.id}
          selectedId={selectedId}
          onShow={onShow}
          lastTile={<UploadCoverButton look="tile" pending={upload.pending} onFile={upload.send} />}
        />
      </div>
    </>
  );
}
