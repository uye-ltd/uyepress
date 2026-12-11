/** Longest artist, album, and label the server accepts. */
export const MAX_TEXT_LENGTH = 300;
/** Earliest and latest year the server accepts. */
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;

/** Keeps the digits of a year input, at most four. */
export function sanitizeYearText(text: string): string {
  return text.replaceAll(/\D/g, '').slice(0, 4);
}

/** Message for a year text that is neither empty nor a year the server accepts. */
export function validateYear(text: string): string | undefined {
  if (text === '') {
    return undefined;
  }
  const year = Number(text);
  return /^\d{4}$/.test(text) && year >= MIN_YEAR && year <= MAX_YEAR
    ? undefined
    : `Enter a year from ${String(MIN_YEAR)} to ${String(MAX_YEAR)}`;
}

/** Parses a year text that passed `validateYear`: empty for none. */
export function parseYear(text: string): number | null {
  return text === '' ? null : Number(text);
}
