import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { createDependencies, createQueryClient } from '@/app/composition/dependencies';
import { sessionQueries } from '@/entities/session';
import { ApiError, NetworkError } from '@/shared/api';
import { readAppConfig } from '@/shared/config';
import { createNoopLogger } from '@/shared/lib/logger';
import type { Logger } from '@/shared/lib/logger';
import { server } from '@tests/support';
import { createFakeSessionRepository } from '@tests/support/session';

describe('createDependencies', () => {
  it('points the API client at the configured origin', async () => {
    const origin = window.location.origin;
    server.use(http.get(`${origin}/api/ping`, () => HttpResponse.json({ ok: true })));

    const dependencies = createDependencies(
      readAppConfig({ API_BASE_URL: origin }),
      createNoopLogger(),
    );
    const { data } = await dependencies.apiClient.get({ url: '/api/ping' });

    expect(data).toEqual({ ok: true });
  });
});

describe('createQueryClient', () => {
  it('logs failed queries and mutations', async () => {
    const logger: Logger = { ...createNoopLogger(), error: vi.fn() };
    const client = createQueryClient(logger);
    const error = new Error('boom');

    await client
      .query({ queryKey: ['x'], queryFn: () => Promise.reject(error), retry: false })
      .catch(() => undefined);
    await client
      .getMutationCache()
      .build(client, { mutationKey: ['m'], mutationFn: () => Promise.reject(error) })
      .execute(undefined)
      .catch(() => undefined);

    expect(logger.error).toHaveBeenCalledWith('Query failed', { error, queryKey: ['x'] });
    expect(logger.error).toHaveBeenCalledWith('Mutation failed', { error, mutationKey: ['m'] });
  });
});

describe('createQueryClient and optional queries', () => {
  it('only warns, because the page works without them', async () => {
    const logger: Logger = { ...createNoopLogger(), warn: vi.fn(), error: vi.fn() };
    const session = createFakeSessionRepository();
    const error = new ApiError(404, undefined, undefined);
    vi.spyOn(session, 'me').mockRejectedValue(error);

    await createQueryClient(logger)
      .query(sessionQueries.me(session))
      .catch(() => undefined);

    expect(logger.warn).toHaveBeenCalledWith('Query failed', {
      error,
      queryKey: ['session', 'me'],
    });
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('createQueryClient retries', () => {
  const retry = createQueryClient(createNoopLogger()).getDefaultOptions().queries?.retry;
  const shouldRetry = (failureCount: number, error: Error): unknown =>
    typeof retry === 'function' ? retry(failureCount, error) : retry;

  it('retries a transient failure once', () => {
    const error = new NetworkError(new TypeError('Failed to fetch'));

    expect(shouldRetry(0, error)).toBe(true);
    expect(shouldRetry(1, error)).toBe(false);
  });

  it('does not retry client errors or invalid responses', () => {
    expect(shouldRetry(0, new ApiError(404, undefined, undefined))).toBe(false);
    expect(shouldRetry(0, new Error('invalid response'))).toBe(false);
  });
});
