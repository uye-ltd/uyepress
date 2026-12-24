import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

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
  server.use(...createHandlers(db, '', createPublishingDb(db), createAuthDb()));
});

const createRepository = () => createHttpSessionRepository(createApiClient({ baseUrl: '' }));

describeSessionRepositoryContract('HTTP repository with mock handlers', createRepository);
describeSessionRepositoryContract('In-memory fake', () => createFakeSessionRepository(true));

describe('createHttpSessionRepository', () => {
  it('reads the session through its query', async () => {
    await expect(
      createTestQueryClient().query(sessionQueries.me(createRepository())),
    ).resolves.toEqual({ admin: true, denied: null, keycloak: true });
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
});

describe('signing out', () => {
  it('fails when the gateway cannot end its session', async () => {
    server.use(http.post('/auth/logout', () => new HttpResponse(null, { status: 503 })));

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
