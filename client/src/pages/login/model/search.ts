import * as z from 'zod';

/** Search params of the sign-in page: the admin page to open afterwards. */
export const loginSearchSchema = z.object({
  next: z.string().optional().catch(undefined),
});

/** The admin page to open after signing in; anything outside the admin opens its start. */
export function nextAdminPath(next: string | undefined): string {
  return next !== undefined && /^\/admin(?:[/?#]|$)/.test(next) && !next.startsWith('/admin/login')
    ? next
    : '/admin';
}
