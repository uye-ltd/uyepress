import * as z from 'zod';

import { LOGIN_ERRORS } from './messages';

/** Search param of a sign-in that failed at the gateway. */
export const loginErrorSchema = z.object({
  login_error: z.enum(LOGIN_ERRORS).optional().catch(undefined),
});

/** Search params of the sign-in page: the admin page to open afterwards, and a failed attempt. */
export const loginSearchSchema = loginErrorSchema.extend({
  next: z.string().optional().catch(undefined),
});

/** The admin page to open after signing in; anything outside the admin opens its start. */
export function nextAdminPath(next: string | undefined): string {
  return next !== undefined && /^\/admin(?:[/?#]|$)/.test(next) && !next.startsWith('/admin/login')
    ? next
    : '/admin';
}
