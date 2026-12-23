import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createHttpSessionRepository } from '@/entities/session/api/http-session-repository';
import { sessionQueries } from '@/entities/session/model/queries';
import { getDenial } from '@/entities/session/model/session';
import { ApiError, createApiClient } from '@/shared/api';
import { createAuthDb, createHandlers, createPublishingDb, createReviewsDb } from '@/shared/mocks';
import { createTestQueryClient, server } from '@tests/support';
import {
  createFakeSessionRepository,
  describeSessionRepositoryContract,
} from '@tests/support/session';

beforeEach(() => {
  const db = createReviewsDb();
  server.use(...createHandlers(db, '', createPublishingDb(db), createAuthDb({ admin: false })));
});

const createRepository = () => createHttpSessionRepository(createApiClient({ baseUrl: '' }));

describeSessionRepositoryContract('HTTP repository with mock handlers', createRepository);
describeSessionRepositoryContract('In-memory fake', () => createFakeSessionRepository());

describe('createHttpSessionRepository', () => {
  it('reads the session through its query', async () => {
    await expect(
      createTestQueryClient().query(sessionQueries.me(createRepository())),
    ).resolves.toEqual({ admin: false, denied: null, keycloak: true });
  });

  it('passes through errors other than a wrong password', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({ title: 'Too Many Requests', status: 429 }, { status: 429 }),
      ),
    );

    await expect(createRepository().signIn('x')).rejects.toMatchObject({ status: 429 });
  });

  it('tells why an account is refused', async () => {
    server.use(
      http.get('/api/v1/auth/me', () =>
        HttpResponse.json({ admin: false, denied: 'role-required', keycloak: true }),
      ),
    );

    await expect(createRepository().me()).resolves.toEqual({
      admin: false,
      denied: 'role-required',
      keycloak: true,
    });
  });

  it('reads a server that knows only the password', async () => {
    server.use(http.get('/api/v1/auth/me', () => HttpResponse.json({ admin: true })));

    await expect(createRepository().me()).resolves.toEqual({
      admin: true,
      denied: null,
      keycloak: false,
    });
  });
});

describe('signing out', () => {
  function gateway(status: number, { keycloak = true } = {}) {
    const answer = vi.fn(() => new HttpResponse(null, { status }));
    server.use(
      http.post('/api/v1/auth/logout', () => HttpResponse.json({ admin: false, keycloak })),
      http.post('/auth/logout', answer),
    );
    return answer;
  }

  it('ends the session of the gateway too', async () => {
    const answer = gateway(204);

    await expect(createRepository().signOut()).resolves.toMatchObject({ admin: false });
    expect(answer).toHaveBeenCalledOnce();
  });

  it('leaves the gateway alone when the server does not use it', async () => {
    const answer = gateway(204, { keycloak: false });

    await createRepository().signOut();

    expect(answer).not.toHaveBeenCalled();
  });

  it.each([404, 405])('works where no gateway answers: %i', async (status) => {
    gateway(status);

    await expect(createRepository().signOut()).resolves.toMatchObject({ admin: false });
  });

  it('fails when the gateway cannot end its session', async () => {
    gateway(503);

    await expect(createRepository().signOut()).rejects.toMatchObject({ status: 503 });
  });
});

describe('getDenial', () => {
  const refusal = (status: number, type: string): ApiError =>
    new ApiError(status, { type, title: 'Forbidden', status }, undefined);

  it('knows the refusals of a signed-in account', () => {
    expect(getDenial(refusal(403, 'urn:uyepress:problem:role-required'))).toBe('role-required');
    expect(getDenial(refusal(403, 'urn:uyepress:problem:second-factor-required'))).toBe(
      'second-factor-required',
    );
  });

  it('ignores other errors', () => {
    expect(getDenial(refusal(403, 'urn:uye-gate:cross-origin'))).toBeNull();
    expect(getDenial(refusal(401, 'urn:uyepress:problem:admin-required'))).toBeNull();
    expect(getDenial(new Error('boom'))).toBeNull();
  });
});
