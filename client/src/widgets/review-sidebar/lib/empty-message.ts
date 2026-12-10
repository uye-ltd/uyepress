/** Explains why the review list shows nothing. */
export function emptyMessage({
  noReviews,
  noStatuses,
}: {
  readonly noReviews: boolean;
  readonly noStatuses: boolean;
}): string {
  if (noReviews) {
    return 'No reviews yet.';
  }
  return noStatuses ? 'No statuses selected.' : 'No reviews match.';
}
