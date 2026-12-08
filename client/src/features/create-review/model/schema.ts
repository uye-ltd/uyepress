import * as z from 'zod';

/** Longest artist or album name accepted in the form. */
const NAME_MAX_LENGTH = 200;

const name = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${what}`)
    .max(NAME_MAX_LENGTH, `Keep the ${what} under ${String(NAME_MAX_LENGTH)} characters`);

/** Validation of the create-review form. */
export const createReviewSchema = z.object({ artist: name('artist'), album: name('album') });
