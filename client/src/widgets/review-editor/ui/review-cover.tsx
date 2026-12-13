import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { coverQueries, CoverSleeve, useCoverRepository } from '@/entities/cover';
import type { Cover } from '@/entities/cover';
import type { Review, TechPart } from '@/entities/review';
import { CoverViewer } from '@/features/pick-cover';

import { headerRecord } from '../model/header-record';

export interface ReviewCoverProps {
  readonly review: Review;
  /** The live tech part, for the caption in the viewer. */
  readonly tech: TechPart;
  /** Show the selected cover without the picker and viewer. */
  readonly readOnly?: boolean;
}

function coverStatus(covers: {
  readonly isSuccess: boolean;
  readonly isError: boolean;
}): 'pending' | 'error' | 'ready' {
  if (covers.isSuccess) return 'ready';
  if (covers.isError) return 'error';
  return 'pending';
}

function selectedCover(covers: readonly Cover[], id: string | null): Cover | null {
  return covers.find((cover) => cover.id === id) ?? null;
}

function coverPosition(covers: readonly Cover[], cover: Cover | null): number | null {
  return cover === null ? null : covers.indexOf(cover) + 1;
}

function ReadOnlyCover({ review }: { readonly review: Review }): ReactNode {
  const covers = useQuery(coverQueries.list(useCoverRepository(), review.id));
  const list = covers.data ?? [];
  const selected = selectedCover(list, review.cover_id);
  return (
    <CoverSleeve
      status={coverStatus(covers)}
      cover={selected}
      position={coverPosition(list, selected)}
      count={list.length}
    />
  );
}

function EditableCover({
  review,
  tech,
}: {
  readonly review: Review;
  readonly tech: TechPart;
}): ReactNode {
  const covers = useQuery(coverQueries.list(useCoverRepository(), review.id));
  const [open, setOpen] = useState(false);
  const list = covers.data ?? [];
  const selected = selectedCover(list, review.cover_id);
  return (
    <>
      <CoverSleeve
        status={coverStatus(covers)}
        cover={selected}
        position={coverPosition(list, selected)}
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

/** The cover sleeve of the review header and the viewer it opens. */
export function ReviewCover({ review, tech, readOnly = false }: ReviewCoverProps): ReactNode {
  return readOnly ? (
    <ReadOnlyCover review={review} />
  ) : (
    <EditableCover review={review} tech={tech} />
  );
}
