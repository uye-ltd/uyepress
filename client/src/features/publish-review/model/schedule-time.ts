const pad = (value: number): string => String(value).padStart(2, '0');

/** Formats a date as the local value of a `datetime-local` input (`YYYY-MM-DDTHH:mm`). */
export function toLocalInputValue(date: Date): string {
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A suggested publication time: the next full hour at least 30 minutes away. */
export function suggestScheduleTime(now: Date): Date {
  const date = new Date(now.getTime() + 30 * 60_000);
  date.setMinutes(60, 0, 0);
  return date;
}

/**
 * Converts a `datetime-local` value (local time) to an ISO date-time in UTC, or explains why it
 * cannot be used.
 */
export function parseScheduleTime(
  value: string,
  now: Date,
): { readonly at: string } | { readonly error: string } {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
    return { error: 'Choose a date and time.' };
  }
  // A date-time without an offset is local time.
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return { error: 'Choose a date and time.' };
  }
  if (date.getTime() <= now.getTime()) {
    return { error: 'Choose a time in the future.' };
  }
  return { at: date.toISOString() };
}

/** Formats a server date-time for people, in local time. */
export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
