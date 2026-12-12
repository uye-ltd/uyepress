import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';
import type { AlbumCaptionProps } from '@/entities/review';

import { useCoverUpload } from '../model/use-cover-upload';
import { useCoverViewer } from '../model/use-cover-viewer';
import { useImageDrop } from '../model/use-image-drop';
import { useViewerKeys } from '../model/use-viewer-keys';
import { useZoom } from '../model/use-zoom';

import { EmptyViewer } from './empty-viewer';
import { FilledViewer } from './filled-viewer';

import styles from './cover-viewer-body.module.css';

export interface CoverViewerBodyProps {
  readonly reviewId: string;
  readonly covers: readonly Cover[];
  readonly selectedId: string | null;
  readonly record: AlbumCaptionProps;
  readonly onClose: () => void;
}

/** State of an open viewer: a square cover beside a column of panels, or the empty state. */
export function CoverViewerBody({
  reviewId,
  covers,
  selectedId,
  record,
  onClose,
}: CoverViewerBodyProps): ReactNode {
  const viewer = useCoverViewer(covers, selectedId ?? covers[0]?.id ?? null);
  const zoom = useZoom();
  const show = (id: string): void => {
    viewer.show(id);
    zoom.reset();
  };
  const upload = useCoverUpload(reviewId, (cover) => {
    show(cover.id);
  });
  const { setZone, dragging } = useImageDrop(upload.send);
  const page = (step: 1 | -1): void => {
    if (viewer.count > 1) {
      viewer.page(step);
      zoom.reset();
    }
  };
  useViewerKeys({
    previous: () => {
      page(-1);
    },
    next: () => {
      page(1);
    },
    zoomIn: zoom.zoomIn,
    zoomOut: zoom.zoomOut,
  });

  return (
    <div ref={setZone} className={styles.root}>
      {viewer.cover === null ? (
        <EmptyViewer record={record} upload={upload} onClose={onClose} />
      ) : (
        <FilledViewer
          reviewId={reviewId}
          covers={covers}
          cover={viewer.cover}
          index={viewer.index}
          selectedId={selectedId}
          record={record}
          zoom={zoom}
          upload={upload}
          onPage={page}
          onShow={show}
          onClose={onClose}
        />
      )}
      {dragging && (
        <p className={styles.dropHint} aria-hidden="true">
          Drop an image to upload it
        </p>
      )}
    </div>
  );
}
