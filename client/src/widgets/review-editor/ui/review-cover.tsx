import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { coverQueries, CoverSleeve, useCoverRepository } from '@/entities/cover';
import type { Review, TechPart } from '@/entities/review';
import { CoverViewer } from '@/features/pick-cover';

import { headerRecord } from '../model/header-record';

export interface ReviewCoverProps {
  readonly review: Review;
  /** The live tech part, for the caption in the viewer. */
  readonly tech: TechPart;
}

/** The cover sleeve of the review header and the viewer it opens. */
export function ReviewCover({ review, tech }: ReviewCoverProps): ReactNode {
  const covers = useQuery(coverQueries.list(useCoverRepository(), review.id));
  const [open, setOpen] = useState(false);
  const list = covers.data ?? [];
  const position = list.findIndex((cover) => cover.id === review.cover_id);
  const selected = position === -1 ? null : (list[position] ?? null);
  return (
    <>
      <CoverSleeve
        status={covers.isPending ? 'pending' : covers.isError ? 'error' : 'ready'}
        cover={selected}
        position={selected === null ? null : position + 1}
        count={list.length}
        onOpen={() => {
          setOpen(true);
        }}
        onRetry={() => void covers.refetch()}
      />
      {covers.isSuccess && (
        <CoverViewer
          open={open}
          onOpenChange={setOpen}
          reviewId={review.id}
          covers={list}
          selectedId={review.cover_id}
          record={headerRecord(review, tech)}
        />
      )}
    </>
  );
}
