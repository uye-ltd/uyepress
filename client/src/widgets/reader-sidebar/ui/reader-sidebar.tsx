import { useInfiniteQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import {
  countFilters,
  publishedReviewQueries,
  usePublishedReviewRepository,
} from '@/entities/published-review';
import type { ReviewFilter } from '@/entities/published-review';
import { Button, TextField } from '@/shared/ui';

import { useSearchText } from '../model/use-search-text';

import { ActiveFilters } from './active-filters';
import { ReaderFilters } from './reader-filters';
import { ReaderResults } from './reader-results';

import styles from './reader-sidebar.module.css';

export interface ReaderSidebarProps {
  readonly filter: ReviewFilter;
  readonly onFilterChange: (filter: ReviewFilter) => void;
  readonly activeSlug: string | undefined;
  readonly getHref: (slug: string) => string;
  readonly onSelect: (slug: string) => void;
}

/** Published reviews with their count, search, order, tag and year filters, and the list. */
export function ReaderSidebar({ filter, onFilterChange, ...list }: ReaderSidebarProps): ReactNode {
  const reviews = useInfiniteQuery(
    publishedReviewQueries.list(usePublishedReviewRepository(), filter),
  );
  const [open, setOpen] = useState(false);
  const filtersId = useId();
  const first = reviews.data?.pages[0];
  const count = countFilters(filter);
  return (
    <nav className={styles.root} aria-label="Reviews">
      <div className={styles.header}>
        <h2 className={styles.title}>Reviews</h2>
        {first !== undefined && (
          <span className={styles.total} aria-label={`${String(first.total)} reviews`}>
            {first.total}
          </span>
        )}
      </div>
      <div className={styles.search}>
        <SearchField filter={filter} onFilterChange={onFilterChange} />
        <span className={styles.filtersButton}>
          <Button
            variant="secondary"
            aria-expanded={open}
            aria-controls={filtersId}
            onClick={() => {
              setOpen(!open);
            }}
          >
            {count === 0 ? 'Filters' : `Filters (${String(count)})`}
          </Button>
        </span>
      </div>
      <div id={filtersId} className={styles.filters} data-open={open || undefined}>
        <ReaderFilters filter={filter} facets={first?.facets} onFilterChange={onFilterChange} />
      </div>
      <ActiveFilters filter={filter} onFilterChange={onFilterChange} />
      <ReaderResults reviews={reviews} filtered={count > 0 || (filter.q ?? '') !== ''} {...list} />
    </nav>
  );
}

function SearchField({
  filter,
  onFilterChange,
}: Pick<ReaderSidebarProps, 'filter' | 'onFilterChange'>): ReactNode {
  const [search, setSearch] = useSearchText(filter.q ?? '', (q) => {
    onFilterChange({ ...filter, q });
  });
  return (
    <span className={styles.field}>
      <TextField
        label="Search reviews"
        type="search"
        value={search}
        onChange={setSearch}
        placeholder="Search"
        hideLabel
      />
    </span>
  );
}
