import { beforeEach, describe, expect, it } from 'vitest';

import { createHandlers } from '@/shared/mocks/handlers';
import { server } from '@tests/support';

beforeEach(() => {
  server.use(...createHandlers());
});

describe('mock handlers', () => {
  it('answers unknown API routes with a 404 problem', async () => {
    const response = await fetch('/api/v1/unknown', { method: 'POST' });

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('application/problem+json');
    await expect(response.json()).resolves.toMatchObject({ status: 404, title: 'Not Found' });
  });

  it('prefixes routes with the API origin', async () => {
    const origin = window.location.origin;
    server.use(...createHandlers(origin));

    const response = await fetch(`${origin}/api/v1/unknown`);

    expect(response.status).toBe(404);
  });
});
