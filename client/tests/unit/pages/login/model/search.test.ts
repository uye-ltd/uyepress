import { describe, expect, it } from 'vitest';

import { loginSearchSchema, nextAdminPath } from '@/pages/login';

describe('nextAdminPath', () => {
  it('keeps admin pages and sends anything else to the admin start', () => {
    expect(nextAdminPath('/admin/reviews/r1?x=1')).toBe('/admin/reviews/r1?x=1');
    expect(nextAdminPath('/admin')).toBe('/admin');
    expect(nextAdminPath(undefined)).toBe('/admin');
    expect(nextAdminPath('https://evil.test/admin')).toBe('/admin');
    expect(nextAdminPath('/administrator')).toBe('/admin');
    expect(nextAdminPath('/admin/login')).toBe('/admin');
  });

  it('ignores a malformed next', () => {
    expect(loginSearchSchema.parse({ next: 5 })).toEqual({ next: undefined });
  });
});
