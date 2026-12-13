const SHORT = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});
const LONG = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});

/** Formats a publication or archive date as a Moscow calendar date, or `Undated`. */
export function formatPublishedDate(iso: string | null, style: 'short' | 'long' = 'short'): string {
  if (iso === null) {
    return 'Undated';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return (style === 'long' ? LONG : SHORT).format(date);
}
