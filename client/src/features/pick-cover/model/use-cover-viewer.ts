import { useState } from 'react';

import type { Cover } from '@/entities/cover';

/** The cover on display, picked by ID, and cyclic paging through the covers. */
export function useCoverViewer(covers: readonly Cover[], initialId: string | null) {
  const [currentId, setCurrentId] = useState<string | null>(initialId);
  const found = covers.findIndex((cover) => cover.id === currentId);
  const index = found === -1 ? 0 : found;
  const count = covers.length;
  return {
    count,
    index,
    cover: covers[index] ?? null,
    page: (step: 1 | -1): void => {
      const target = covers[(index + step + count) % count];
      if (target !== undefined) {
        setCurrentId(target.id);
      }
    },
    show: (id: string): void => {
      setCurrentId(id);
    },
  };
}
