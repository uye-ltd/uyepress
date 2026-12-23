import { describe, expect, it } from 'vitest';

import { createAuthDb, createPublishingDb, MOCK_ADMIN_PASSWORD } from '@/shared/mocks';
import { createHandlers } from '@/shared/mocks/handlers';
import { createReviewsDb } from '@/shared/mocks/reviews-db';
import { server } from '@tests/support';
import { PUBLISHED_SEED } from '@tests/support/published-review';

function setup(options: Parameters<typeof createReviewsDb>[0] = {}) {
  let now = Date.parse('2026-01-01T00:00:00Z');
  const db = createReviewsDb({ now: () => now, ...options });
  server.use(...createHandlers(db));
  return {
    db,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

describe('mock handlers', () => {
  it('answers unknown API routes with a 404 problem', async () => {
    setup();
    const response = await fetch('/api/v1/unknown', { method: 'POST' });

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toBe('application/problem+json');
    await expect(response.json()).resolves.toMatchObject({ status: 404, title: 'Not Found' });
  });

  it('prefixes routes with the API origin', async () => {
    const origin = window.location.origin;
    server.use(...createHandlers(createReviewsDb(), origin));

    const response = await fetch(`${origin}/api/v1/unknown`);

    expect(response.status).toBe(404);
  });

  it('lets the year and label of a new review win over the found ones', async () => {
    const { advance } = setup({ lookupDelayMs: 1000 });
    const post = async (body: unknown) =>
      (await (await fetch('/api/v1/reviews', json(body))).json()) as { id: string };
    const read = async (id: string) =>
      (await (await fetch(`/api/v1/reviews/${id}`)).json()) as {
        tech: { year: number | null; label: string | null };
      };
    const mine = await post({ artist: 'A', album: 'B', year: 1999, label: 'Other' });
    const spelled = await post({ artist: 'A', album: 'B', label: ' cold SPRING ' });
    const blank = await post({ artist: 'A', album: 'B', label: '  ' });

    expect((await read(mine.id)).tech).toMatchObject({ year: 1999, label: 'Other' });
    advance(1000);

    expect((await read(mine.id)).tech).toMatchObject({ year: 1999, label: 'Other' });
    expect((await read(spelled.id)).tech).toMatchObject({ year: 2023, label: 'Cold Spring' });
    expect((await read(blank.id)).tech).toMatchObject({ year: 2023, label: 'Cold Spring' });
  });

  it('rejects a year outside the server range', async () => {
    setup();

    const response = await fetch('/api/v1/reviews', json({ artist: 'A', album: 'B', year: 999 }));

    expect(response.status).toBe(422);
  });

  it('runs a lookup through pending, running, and done', async () => {
    const { advance } = setup({ lookupDelayMs: 1000 });
    const created = (await (
      await fetch('/api/v1/reviews', json({ artist: 'Daniel Crommie', album: 'Animosity' }))
    ).json()) as { id: string };
    const read = async () =>
      (await (await fetch(`/api/v1/reviews/${created.id}`)).json()) as Record<string, unknown>;

    expect((await fetch(`/api/v1/reviews/${created.id}/dossier`)).status).toBe(404);
    advance(600);
    expect(await read()).toMatchObject({ lookup_status: 'running' });
    expect((await fetch(`/api/v1/reviews/${created.id}/lookup`, { method: 'POST' })).status).toBe(
      409,
    );
    advance(600);
    expect(await read()).toMatchObject({
      lookup_status: 'done',
      tech: {
        year: 2023,
        label: 'Cold Spring',
        tags: ['dark_ambient', 'drone', 'space_ambient', 'electronic'],
      },
    });
    expect((await fetch(`/api/v1/reviews/${created.id}/dossier`)).status).toBe(200);
    const covers = (await (
      await fetch(`/api/v1/reviews/${created.id}/covers`)
    ).json()) as unknown[];
    expect(covers).toHaveLength(2);
    expect((await fetch(`/api/v1/reviews/${created.id}/lookup`, { method: 'POST' })).status).toBe(
      202,
    );
  });

  it('fails the lookup of an artist named "fail"', () => {
    const { db } = setup();
    const review = db.create('Fail Band', 'X');

    expect(db.find(review.id)).toMatchObject({
      lookup_status: 'failed',
      lookup_error: expect.any(String),
    });
    expect(db.tagSuggestions(review.id)).toEqual([]);
  });

  it('validates input and reports missing reviews', async () => {
    const { db } = setup();
    const review = db.create('A', 'B');

    expect((await fetch('/api/v1/reviews', json({ artist: ' ', album: 'x' }))).status).toBe(422);
    expect(
      (
        await fetch(`/api/v1/reviews/${review.id}`, {
          ...json({ post_mode: 'video' }),
          method: 'PATCH',
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await fetch(`/api/v1/reviews/${review.id}`, {
          ...json({ cover_id: 'nope' }),
          method: 'PATCH',
        })
      ).status,
    ).toBe(404);
    expect((await fetch('/api/v1/reviews/missing', { ...json({}), method: 'PATCH' })).status).toBe(
      404,
    );
    expect(
      (await fetch(`/api/v1/reviews/${review.id}/covers`, { method: 'POST', body: new FormData() }))
        .status,
    ).toBe(422);
    for (const path of ['', '/lookup', '/tag-suggestions', '/covers']) {
      const method = path === '/lookup' ? 'POST' : 'GET';
      expect((await fetch(`/api/v1/reviews/missing${path}`, { method })).status).toBe(404);
    }
    expect((await fetch('/api/v1/reviews/missing', { method: 'DELETE' })).status).toBe(404);
    expect((await fetch('/api/v1/covers/missing/image')).status).toBe(404);
    expect((await fetch(`/api/v1/reviews/${review.id}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('saves partial updates like the server and filters the list', async () => {
    const { db } = setup({ seed: [{ artist: 'Lustmord', album: 'Heresy', done: true }] });
    const [seeded] = db.list();
    const review = db.find(seeded?.id ?? '');
    const tech = {
      ...review?.tech,
      artist: 'Lustmord',
      title: 'Heresy',
      label: '  ',
      tags: ['Post-Rock', 'post rock'],
      links: review?.tech.links ?? [],
    };

    const response = await fetch(`/api/v1/reviews/${seeded?.id ?? ''}`, {
      ...json({ tech, post_mode: 'text', body: null }),
      method: 'PATCH',
    });

    await expect(response.json()).resolves.toMatchObject({
      post_mode: 'text',
      tech: { label: null, tags: ['post_rock'] },
    });
    expect(db.list({ q: 'heresy' })).toHaveLength(1);
    expect(db.list({ q: 'nothing' })).toHaveLength(0);
    expect(db.list({ status: 'published' })).toHaveLength(0);
    const listed = (await (await fetch('/api/v1/reviews?status=draft&q=lust')).json()) as unknown[];
    expect(listed).toHaveLength(1);
  });

  it('accepts an image upload and selects it when there is no cover', async () => {
    const { db } = setup({ lookupDelayMs: 60_000 });
    const review = db.create('A', 'B');
    const form = new FormData();
    form.set('file', new File(['x'], 'a.png', { type: 'image/png' }));

    const response = await fetch(`/api/v1/reviews/${review.id}/covers`, {
      method: 'POST',
      body: form,
    });
    const cover = (await response.json()) as { id: string };

    expect(response.status).toBe(201);
    expect(db.find(review.id)?.cover_id).toBe(cover.id);
    expect((await fetch(`/api/v1/covers/${cover.id}/thumbnail`)).headers.get('Content-Type')).toBe(
      'image/svg+xml',
    );
    expect(db.addCover('missing', { width: 1, height: 1 })).toBeUndefined();
    expect(db.update('missing', {})).toBeUndefined();
    expect(db.lookup('missing')).toBeUndefined();
  });
});

describe('mock handlers: session and public routes', () => {
  function signedOut() {
    const db = createReviewsDb({ seed: PUBLISHED_SEED });
    server.use(...createHandlers(db, '', createPublishingDb(db), createAuthDb({ admin: false })));
    return db;
  }

  it('refuses admin routes without a session and allows them after signing in', async () => {
    signedOut();

    const refused = await fetch('/api/v1/reviews');
    expect(refused.status).toBe(401);
    await expect(refused.json()).resolves.toMatchObject({
      type: 'urn:uyepress:problem:admin-required',
    });
    expect((await fetch('/api/v1/auth/login', json({ password: 'x' }))).status).toBe(401);
    expect((await fetch('/api/v1/auth/login', json({}))).status).toBe(422);
    await fetch('/api/v1/auth/login', json({ password: MOCK_ADMIN_PASSWORD }));
    expect((await fetch('/api/v1/reviews')).status).toBe(200);
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    await expect((await fetch('/api/v1/auth/me')).json()).resolves.toMatchObject({ admin: false });
  });

  it('keeps the session in storage across handler sets', () => {
    const storage = new Map<string, string>();
    const options = {
      storage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    };
    createAuthDb(options).signIn(MOCK_ADMIN_PASSWORD);

    expect(createAuthDb(options).admin()).toBe(true);
  });

  it('serves published reviews, filters, and their parts anonymously', async () => {
    const db = signedOut();
    const [herzsprung] = db.all().filter((review) => review.slug === 'gb-herzsprung');

    const page = (await (await fetch('/api/v1/public/reviews?sort=year&limit=1')).json()) as {
      items: { slug: string }[];
      next_cursor: string;
    };
    expect(page.items.map((item) => item.slug)).toEqual(['gb-herzsprung']);
    const next = (await (
      await fetch(
        `/api/v1/public/reviews?sort=year&cursor=${page.next_cursor}&decade=2020&year=2025`,
      )
    ).json()) as { items: { slug: string }[] };
    expect(next.items).toEqual([]);
    expect((await fetch('/api/v1/public/reviews?cursor=x')).status).toBe(422);
    expect((await fetch('/api/v1/public/reviews?q=soar&tags=%23Folk')).ok).toBe(true);

    expect((await fetch(`/api/v1/public/reviews/${herzsprung?.id ?? ''}`)).ok).toBe(true);
    expect((await fetch('/api/v1/public/reviews/nothing')).status).toBe(404);
    expect((await fetch('/api/v1/public/reviews/nothing/related')).status).toBe(404);
    expect((await fetch('/api/v1/public/reviews/nothing/dossier')).status).toBe(404);
    await expect(
      (await fetch('/api/v1/public/reviews/gb-herzsprung/related')).json(),
    ).resolves.toMatchObject({ groups: [{ kind: 'artist' }] });

    const tracks = await fetch('/api/v1/public/reviews/gb-herzsprung/albums/bandcamp/tracks');
    expect(tracks.ok).toBe(true);
    expect((await fetch('/api/v1/public/reviews/gb-herzsprung/albums/tidal/tracks')).status).toBe(
      404,
    );
    expect(
      (await fetch('/api/v1/public/reviews/gb-herzsprung/albums/bandcamp/tracks/1/stream')).ok,
    ).toBe(true);
    expect(
      (await fetch('/api/v1/public/reviews/gb-herzsprung/albums/bandcamp/tracks/3/stream')).status,
    ).toBe(404);
    await expect((await fetch('/api/v1/public/spotify-client')).json()).resolves.toEqual({
      client_id: 'mock-spotify-client',
    });
    expect((await fetch(`/api/v1/public/covers/${herzsprung?.cover_id ?? ''}/image`)).ok).toBe(
      true,
    );
    expect((await fetch('/api/v1/public/covers/nothing/image')).status).toBe(404);
    expect(await (await fetch('/api/v1/public/meta?path=/')).text()).toContain('<title>');
  });

  it('links the review page at the end of a preview with its ID', async () => {
    const db = createReviewsDb({ seed: PUBLISHED_SEED });
    server.use(...createHandlers(db));
    const [review] = db.all();

    const post = (await (
      await fetch(
        '/api/v1/render',
        json({ body: null, tech: review?.tech, post_mode: 'caption', review_id: review?.id }),
      )
    ).json()) as { text: string };

    expect(post.text.endsWith('uyepress')).toBe(true);
  });
});
