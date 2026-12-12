import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';

import { createHttpSessionRepository } from '@/entities/session/api/http-session-repository';
import { sessionQueries } from '@/entities/session/model/queries';
import { createApiClient } from '@/shared/api';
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
    ).resolves.toEqual({ admin: false });
  });

  it('passes through errors other than a wrong password', async () => {
    server.use(
      http.post('/api/v1/auth/login', () =>
        HttpResponse.json({ title: 'Too Many Requests', status: 429 }, { status: 429 }),
      ),
    );

    await expect(createRepository().signIn('x')).rejects.toMatchObject({ status: 429 });
  });
});
