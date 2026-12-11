import * as z from 'zod';

import { MAX_TEXT_LENGTH, validateYear } from '@/entities/review';

/** Longest artist or album name accepted in the form. */
const NAME_MAX_LENGTH = 200;

const name = (what: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter the ${what}`)
    .max(NAME_MAX_LENGTH, `Keep the ${what} under ${String(NAME_MAX_LENGTH)} characters`);

/** Validation of the create-review form; year and label are optional hints for the lookup. */
export const createReviewSchema = z.object({
  artist: name('artist'),
  album: name('album'),
  year: z.string().superRefine((text, context) => {
    const message = validateYear(text);
    if (message !== undefined) {
      context.addIssue({ code: 'custom', message });
    }
  }),
  label: z
    .string()
    .trim()
    .max(MAX_TEXT_LENGTH, `Keep the label under ${String(MAX_TEXT_LENGTH)} characters`),
});
