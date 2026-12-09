import type { ReactNode } from 'react';

import type { Cover } from '@/entities/cover';
import type { AlbumCaptionProps } from '@/entities/review';
import { Dialog } from '@/shared/ui';

import { CoverViewerBody } from './cover-viewer-body';

export interface CoverViewerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly reviewId: string;
  readonly covers: readonly Cover[];
  /** The cover the review uses; the viewer opens on it. */
  readonly selectedId: string | null;
  /** The record the covers belong to. */
  readonly record: AlbumCaptionProps;
}

/** Fullscreen viewer of a review's covers: paging, zoom, upload, and the choice of the cover to use. */
export function CoverViewer({
  open,
  onOpenChange,
  reviewId,
  covers,
  selectedId,
  record,
}: CoverViewerProps): ReactNode {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Covers" size="fullscreen">
      <CoverViewerBody
        reviewId={reviewId}
        covers={covers}
        selectedId={selectedId}
        record={record}
        onClose={() => {
          onOpenChange(false);
        }}
      />
    </Dialog>
  );
}
