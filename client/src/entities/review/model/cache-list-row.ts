import type { Query, QueryClient } from '@tanstack/react-query';

import { reviewKeys } from './queries';
import type { ReviewSummary } from './review';

/** Whether `row` comes before `other` in the server's order: newest change first, then ID. */
function precedes(row: ReviewSummary, other: ReviewSummary): boolean {
  const newer = Date.parse(row.updated_at) - Date.parse(other.updated_at);
  return newer > 0 || (newer === 0 && row.id < other.id);
}

/** Replaces a review's row and moves it to its place; the other rows keep their order. */
function replaceRow(rows: readonly ReviewSummary[], row: ReviewSummary): ReviewSummary[] {
  const others = rows.filter(({ id }) => id !== row.id);
  const index = others.findIndex((other) => precedes(row, other));
  return others.toSpliced(index === -1 ? others.length : index, 0, row);
}

type ListQuery = Query<unknown, Error, unknown>;

function rowsOf(query: ListQuery): readonly ReviewSummary[] | undefined {
  return query.state.data as readonly ReviewSummary[] | undefined;
}

function isFiltered(query: ListQuery): boolean {
  const [, , filter] = query.queryKey as ReturnType<typeof reviewKeys.list>;
  return filter.status !== null || filter.q !== '';
}

/** Whether a field the list filters match on differs between two rows. */
function differs(old: ReviewSummary, row: ReviewSummary): boolean {
  return old.artist !== row.artist || old.album !== row.album || old.status !== row.status;
}

/** Whether storing the row cannot make the list right, given whether it already holds it. */
function needsRead(query: ListQuery, holds: boolean, rematch: boolean): boolean {
  return holds ? isFiltered(query) && rematch : !isFiltered(query) || rematch;
}

/** Stores the row where the list holds the review, and reads the list again if that cannot do. */
function updateList(
  queryClient: QueryClient,
  query: ListQuery,
  row: ReviewSummary,
  { rematch, interrupted }: { rematch: boolean; interrupted: boolean },
): void {
  const { queryKey } = query;
  const rows = rowsOf(query);
  const held = rows?.some(({ id }) => id === row.id) === true ? rows : undefined;
  // Read before the row is stored, which marks the query as fresh.
  const outdated =
    interrupted || query.state.isInvalidated || needsRead(query, held !== undefined, rematch);
  if (held !== undefined) {
    queryClient.setQueryData(queryKey, replaceRow(held, row));
  }
  if (outdated) {
    void queryClient.invalidateQueries({ queryKey, exact: true });
  }
}

/**
 * Puts a written review's row into the cached lists, and reads a list again only when the row
 * alone cannot make it right.
 */
export async function cacheListRow(queryClient: QueryClient, row: ReviewSummary): Promise<void> {
  const queries = queryClient.getQueryCache().findAll({ queryKey: reviewKeys.lists() });
  // A read in flight may resolve later with older rows, so it is cancelled and repeated.
  const reading = new Set(queries.filter(({ state }) => state.fetchStatus !== 'idle'));
  await Promise.all(
    [...reading].map(({ queryKey }) => queryClient.cancelQueries({ queryKey, exact: true })),
  );

  const cached = queries.flatMap((query) => rowsOf(query)?.filter(({ id }) => id === row.id) ?? []);
  if (cached.length === 0) {
    // A new review: only the server knows which lists it belongs to.
    void queryClient.invalidateQueries({ queryKey: reviewKeys.lists() });
    return;
  }
  const rematch = cached.some((old) => differs(old, row));
  for (const query of queries) {
    updateList(queryClient, query, row, { rematch, interrupted: reading.has(query) });
  }
}
