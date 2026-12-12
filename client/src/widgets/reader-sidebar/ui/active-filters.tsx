import type { ReactNode } from 'react';

import type { ReviewFilter } from '@/entities/published-review';
import { Button, Chip } from '@/shared/ui';

import styles from './reader-sidebar.module.css';

export interface ActiveFiltersProps {
  readonly filter: ReviewFilter;
  readonly onFilterChange: (filter: ReviewFilter) => void;
}

/** The year, or else the decade, as a chip label with the filter that removes it. */
function timeChip(filter: ReviewFilter): { label: string; without: ReviewFilter } | null {
  if (filter.year !== undefined) {
    return { label: String(filter.year), without: { ...filter, year: undefined } };
  }
  if (filter.decade !== undefined) {
    return { label: `${String(filter.decade)}s`, without: { ...filter, decade: undefined } };
  }
  return null;
}

/** The chosen tags, decade, and year as removable chips, with `Clear`. */
export function ActiveFilters({ filter, onFilterChange }: ActiveFiltersProps): ReactNode {
  const tags = filter.tags ?? [];
  const time = timeChip(filter);
  if (tags.length === 0 && time === null && (filter.q ?? '') === '') {
    return null;
  }
  return (
    <div className={styles.active} role="group" aria-label="Active filters">
      {tags.map((tag) => (
        <Chip
          key={tag}
          removeLabel={`Remove #${tag}`}
          onRemove={() => {
            onFilterChange({ ...filter, tags: tags.filter((item) => item !== tag) });
          }}
        >
          #{tag}
        </Chip>
      ))}
      {time !== null && (
        <Chip
          removeLabel={`Remove ${time.label}`}
          onRemove={() => {
            onFilterChange(time.without);
          }}
        >
          {time.label}
        </Chip>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          onFilterChange({ sort: filter.sort });
        }}
      >
        Clear
      </Button>
    </div>
  );
}
