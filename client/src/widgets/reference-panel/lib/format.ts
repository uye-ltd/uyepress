/** Formats a count for display, such as `12 345`. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}
