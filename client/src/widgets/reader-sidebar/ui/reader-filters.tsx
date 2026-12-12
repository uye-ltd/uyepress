import { useState } from 'react';
import type { ReactNode } from 'react';

import { REVIEW_SORTS } from '@/entities/published-review';
import type { ReviewFacets, ReviewFilter } from '@/entities/published-review';
import { Button, ChipButton, SectionLabel, SegmentedControl, ToggleGrid } from '@/shared/ui';

import { SORT_LABELS, TOP_TAGS } from '../lib/labels';

import styles from './reader-sidebar.module.css';

export interface ReaderFiltersProps {
  readonly filter: ReviewFilter;
  readonly facets: ReviewFacets | undefined;
  readonly onFilterChange: (filter: ReviewFilter) => void;
}

/** Order, the most common tags, and decades that open their years. */
export function ReaderFilters({ filter, facets, onFilterChange }: ReaderFiltersProps): ReactNode {
  return (
    <>
      <SegmentedControl
        label="Sort"
        stretch
        value={filter.sort ?? 'newest'}
        options={REVIEW_SORTS.map((sort) => ({ value: sort, label: SORT_LABELS[sort] }))}
        onValueChange={(sort) => {
          onFilterChange({ ...filter, sort });
        }}
      />
      <TagFilter filter={filter} facets={facets} onFilterChange={onFilterChange} />
      <YearFilter filter={filter} facets={facets} onFilterChange={onFilterChange} />
    </>
  );
}

function TagFilter({ filter, facets, onFilterChange }: ReaderFiltersProps): ReactNode {
  const [all, setAll] = useState(false);
  const tags = facets?.tags ?? [];
  if (tags.length === 0) {
    return null;
  }
  const selected = filter.tags ?? [];
  const shown = all ? tags : tags.slice(0, TOP_TAGS);
  return (
    <div className={styles.group}>
      <SectionLabel>Tags</SectionLabel>
      <ToggleGrid
        label="Tags"
        values={selected}
        options={shown.map(({ tag, count }) => ({ value: tag, label: `#${tag}`, count }))}
        onValuesChange={(values) => {
          // Selected tags hidden behind `Show all` stay selected.
          const hidden = selected.filter((tag) => !shown.some((item) => item.tag === tag));
          onFilterChange({ ...filter, tags: [...hidden, ...values] });
        }}
      />
      {tags.length > TOP_TAGS && (
        <span className={styles.more}>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={all}
            onClick={() => {
              setAll(!all);
            }}
          >
            {all ? 'Fewer tags' : `Show all tags (${String(tags.length)})`}
          </Button>
        </span>
      )}
    </div>
  );
}

function YearFilter({ filter, facets, onFilterChange }: ReaderFiltersProps): ReactNode {
  const decades = facets?.decades ?? [];
  if (decades.length === 0) {
    return null;
  }
  const years = filter.decade === undefined ? [] : (facets?.years ?? []);
  return (
    <div className={styles.group}>
      <SectionLabel>Year</SectionLabel>
      <div className={styles.chips} role="group" aria-label="Decades">
        {decades.map(({ value, count }) => (
          <ChipButton
            key={value}
            variant="toggle"
            pressed={filter.decade === value}
            title={`${String(count)} reviews`}
            onClick={() => {
              const decade = filter.decade === value ? undefined : value;
              onFilterChange({ ...filter, decade, year: undefined });
            }}
          >
            {`${String(value)}s`}
          </ChipButton>
        ))}
      </div>
      {years.length > 0 && (
        <div className={styles.chips} role="group" aria-label="Years">
          {years.map(({ value, count }) => (
            <ChipButton
              key={value}
              variant="toggle"
              pressed={filter.year === value}
              title={`${String(count)} reviews`}
              onClick={() => {
                onFilterChange({ ...filter, year: filter.year === value ? undefined : value });
              }}
            >
              {String(value)}
            </ChipButton>
          ))}
        </div>
      )}
    </div>
  );
}
