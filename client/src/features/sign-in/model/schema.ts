import * as z from 'zod';

/** The sign-in form: a password that is not blank. */
export const signInSchema = z.object({
  password: z.string().refine((value) => value.trim() !== '', 'Enter the password'),
});
