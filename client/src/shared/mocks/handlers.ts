import { http, HttpResponse } from 'msw';

import { apiSchemas } from '@/shared/api';
import type { AlbumSource } from '@/shared/api';

import { findAlbum, silence } from './albums';
import { createAuthDb } from './auth-db';
import type { AuthDb } from './auth-db';
import { createPublishingDb, isFailure } from './publishing-db';
import type { MockFailure, PublishingDb } from './publishing-db';
import { createReader } from './reader';
import type { Reader } from './reader';
import { createReviewsDb } from './reviews-db';
import type { ReviewsDb } from './reviews-db';

const PROBLEM = { 'Content-Type': 'application/problem+json' };

function problem(status: number, title: string, detail?: unknown): Response {
  return HttpResponse.json(
    { type: 'about:blank', title, status, detail },
    { status, headers: PROBLEM },
  );
}

function failureResponse({ status, type, detail, errors, retryAfter }: MockFailure): Response {
  return HttpResponse.json(
    {
      type: type === undefined ? 'about:blank' : `urn:uyepress:problem:${type}`,
      title: status === 404 ? 'Not Found' : 'Request failed',
      status,
      detail,
      errors: errors ?? null,
    },
    {
      status,
      headers: {
        ...PROBLEM,
        ...(retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) }),
      },
    },
  );
}

/** Answers a mock result as JSON, or its failure as a problem response. */
function respond(result: object, status = 200): Response {
  return isFailure(result)
    ? failureResponse(result.failure)
    : HttpResponse.json(result, { status });
}

const invalidBody = (): Response =>
  problem(422, 'Unprocessable Content', 'Request validation failed');

const notFound = (): Response => problem(404, 'Not Found', 'Review not found');

/** Placeholder artwork served for every mock cover. */
function coverImage(id: string): Response {
  let hue = 0;
  for (const char of id) {
    hue = (hue * 31 + char.charCodeAt(0)) % 360;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="hsl(${String(hue)} 45% 35%)"/><circle cx="5" cy="5" r="3" fill="hsl(${String(hue)} 45% 65%)"/></svg>`;
  return new HttpResponse(svg, { headers: { 'Content-Type': 'image/svg+xml' } });
}

/** Handlers implementing the API contract from `openapi/openapi.json` on top of `db`. */
export function createHandlers(
  db: ReviewsDb = createReviewsDb(),
  baseUrl = '',
  publishing: PublishingDb = createPublishingDb(db),
  auth: AuthDb = createAuthDb(),
) {
  const reviews = `${baseUrl}/api/v1/reviews`;
  const channels = `${baseUrl}/api/v1/channels`;
  const json = (request: Request): Promise<unknown> => request.json().catch(() => null);
  return [
    // Keep first: like `require_admin`, every route but auth and public ones needs the session.
    http.all(`${baseUrl}/api/v1/*`, ({ request }) => {
      const path = new URL(request.url).pathname.slice(baseUrl.length);
      const open = path.startsWith('/api/v1/auth/') || path.startsWith('/api/v1/public/');
      return open || auth.admin()
        ? undefined
        : failureResponse({ status: 401, type: 'admin-required', detail: 'Sign in as the admin' });
    }),
    ...authHandlers(auth, baseUrl, json),
    ...publicHandlers(createReader(db), baseUrl),
    ...albumHandlers(baseUrl),
    ...publishingHandlers(publishing, baseUrl, json),
    http.get(reviews, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const status = apiSchemas.zReviewStatus.safeParse(params.get('status'));
      return HttpResponse.json(
        db.list({ status: status.success ? status.data : null, q: params.get('q') }),
      );
    }),

    http.post(reviews, async ({ request }) => {
      const body = apiSchemas.zCreateReview.safeParse(await request.json().catch(() => null));
      if (!body.success || body.data.artist.trim() === '' || body.data.album.trim() === '') {
        return problem(422, 'Unprocessable Content', 'Artist and album must not be blank');
      }
      const { artist, album, year, label } = body.data;
      const trimmed = label?.trim() ?? '';
      const hints = { year: year ?? null, label: trimmed === '' ? null : trimmed };
      return HttpResponse.json(db.create(artist.trim(), album.trim(), hints), { status: 201 });
    }),

    http.get<{ id: string }>(`${reviews}/:id`, ({ params }) => {
      const review = db.find(params.id);
      return review === undefined ? notFound() : HttpResponse.json(review);
    }),

    http.patch<{ id: string }>(`${reviews}/:id`, async ({ params, request }) => {
      const body = apiSchemas.zUpdateReview.safeParse(await request.json().catch(() => null));
      if (!body.success) {
        return problem(422, 'Unprocessable Content', 'Request validation failed');
      }
      const review = db.update(params.id, body.data);
      if (review === 'unknown-cover') {
        return problem(404, 'Not Found', 'Cover not found');
      }
      return review === undefined ? notFound() : HttpResponse.json(review);
    }),

    http.delete<{ id: string }>(`${reviews}/:id`, ({ params }) =>
      db.remove(params.id) ? new HttpResponse(null, { status: 204 }) : notFound(),
    ),

    http.post<{ id: string }>(`${reviews}/:id/lookup`, ({ params }) => {
      const review = db.lookup(params.id);
      if (review === 'conflict') {
        return problem(409, 'Conflict', 'A lookup of this review is already queued or running');
      }
      return review === undefined ? notFound() : HttpResponse.json(review, { status: 202 });
    }),

    http.get<{ id: string }>(`${reviews}/:id/dossier`, ({ params }) => {
      const dossier = db.dossier(params.id);
      return dossier === undefined
        ? problem(404, 'Not Found', 'The review has no dossier yet')
        : HttpResponse.json(dossier);
    }),

    http.get<{ id: string }>(`${reviews}/:id/tag-suggestions`, ({ params }) => {
      const suggestions = db.tagSuggestions(params.id);
      return suggestions === undefined ? notFound() : HttpResponse.json(suggestions);
    }),

    http.get<{ id: string }>(`${reviews}/:id/covers`, ({ params }) => {
      const covers = db.covers(params.id);
      return covers === undefined ? notFound() : HttpResponse.json(covers);
    }),

    http.post<{ id: string }>(`${reviews}/:id/covers`, async ({ params, request }) => {
      const form = await request.formData().catch(() => null);
      const file = form?.get('file');
      if (!(file instanceof Blob) || !file.type.startsWith('image/')) {
        return problem(422, 'Unprocessable Content', 'Upload a JPEG, PNG, or WebP image');
      }
      const cover = db.addCover(params.id, { width: 1000, height: 1000 });
      return cover === undefined ? notFound() : HttpResponse.json(cover, { status: 201 });
    }),

    http.get<{ id: string }>(`${baseUrl}/api/v1/covers/:id/:variant`, ({ params }) =>
      db.hasCover(params.id) ? coverImage(params.id) : problem(404, 'Not Found', 'Cover not found'),
    ),

    http.get(channels, () => HttpResponse.json(publishing.channels())),

    http.post(channels, async ({ request }) => {
      const body = apiSchemas.zCreateChannel.safeParse(await json(request));
      return body.success ? respond(publishing.createChannel(body.data), 201) : invalidBody();
    }),

    http.patch<{ id: string }>(`${channels}/:id`, async ({ params, request }) => {
      const body = apiSchemas.zUpdateChannel.safeParse(await json(request));
      return body.success ? respond(publishing.updateChannel(params.id, body.data)) : invalidBody();
    }),

    http.delete<{ id: string }>(`${channels}/:id`, ({ params }) =>
      publishing.removeChannel(params.id)
        ? new HttpResponse(null, { status: 204 })
        : problem(404, 'Not Found', `Channel ${params.id} was not found`),
    ),

    http.post<{ id: string }>(`${channels}/:id/check`, ({ params }) =>
      respond(publishing.checkChannel(params.id)),
    ),

    // Keep last: API routes without a mock answer like the backend does for unknown routes.
    http.all(`${baseUrl}/api/*`, () => problem(404, 'Not Found', 'No mock handler for this route')),
  ];
}

function authHandlers(auth: AuthDb, baseUrl: string, json: (request: Request) => Promise<unknown>) {
  const base = `${baseUrl}/api/v1/auth`;
  const state = () => HttpResponse.json({ admin: auth.admin(), keycloak: true });
  return [
    http.get(`${base}/me`, state),
    http.post(`${base}/login`, async ({ request }) => {
      const body = apiSchemas.zLoginRequest.safeParse(await json(request));
      if (!body.success) {
        return invalidBody();
      }
      return auth.signIn(body.data.password)
        ? state()
        : failureResponse({ status: 401, type: 'invalid-password', detail: 'Wrong password' });
    }),
    http.post(`${base}/logout`, () => {
      auth.signOut();
      return state();
    }),
    http.post(`${baseUrl}/auth/logout`, () => new HttpResponse(null, { status: 204 })),
  ];
}

const reviewNotFound = (): Response => problem(404, 'Not Found', 'No published review');

function publicHandlers(reader: Reader, baseUrl: string) {
  const base = `${baseUrl}/api/v1/public`;
  const number = (value: string | null): number | null => (value === null ? null : Number(value));
  const service = (value: string): AlbumSource | undefined =>
    value === 'spotify' || value === 'bandcamp' ? value : undefined;
  return [
    http.get(`${base}/reviews`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = reader.list({
        q: params.get('q'),
        tags: params.getAll('tags'),
        decade: number(params.get('decade')),
        year: number(params.get('year')),
        sort: params.get('sort'),
        cursor: params.get('cursor'),
        limit: number(params.get('limit')),
      });
      return page === 'invalid-cursor'
        ? problem(422, 'Unprocessable Content', 'Invalid cursor')
        : HttpResponse.json(page);
    }),

    // An old ID answers the review itself, as `fetch` does after following the server's 308.
    http.get<{ slug: string }>(`${base}/reviews/:slug`, ({ params }) => {
      const review = reader.read(params.slug);
      return review === undefined ? reviewNotFound() : HttpResponse.json(review);
    }),

    http.get<{ slug: string }>(`${base}/reviews/:slug/related`, ({ params }) => {
      const groups = reader.related(params.slug);
      return groups === undefined ? reviewNotFound() : HttpResponse.json({ groups });
    }),

    http.get<{ slug: string }>(`${base}/reviews/:slug/part-references`, ({ params }) => {
      const references = reader.partReferences(params.slug);
      return references === undefined ? reviewNotFound() : HttpResponse.json(references);
    }),
    http.get<{ slug: string }>(`${base}/reviews/:slug/dossier`, ({ params }) => {
      const dossier = reader.dossier(params.slug);
      return dossier === undefined ? reviewNotFound() : HttpResponse.json(dossier);
    }),

    http.get<{ slug: string; service: string }>(
      `${base}/reviews/:slug/albums/:service/tracks`,
      ({ params }) => {
        const source = service(params.service);
        const url = source === undefined ? undefined : reader.albumUrl(params.slug, source);
        const album = url === undefined ? undefined : findAlbum(url);
        return album === undefined ? reviewNotFound() : HttpResponse.json(album);
      },
    ),

    http.get<{ slug: string; service: string; id: string }>(
      `${base}/reviews/:slug/albums/:service/tracks/:id/stream`,
      ({ params }) => {
        const source = service(params.service);
        const url = source === undefined ? undefined : reader.albumUrl(params.slug, source);
        const track = (url === undefined ? undefined : findAlbum(url))?.tracks.find(
          ({ id }) => id === params.id,
        );
        return track?.playable === true && track.uri === null
          ? HttpResponse.json({ url: silence(track.duration_seconds) })
          : failureResponse({
              status: 404,
              type: 'track-not-playable',
              detail: 'The track has no stream',
            });
      },
    ),

    http.get(`${base}/spotify-client`, () =>
      HttpResponse.json({ client_id: 'mock-spotify-client' }),
    ),

    http.get<{ id: string }>(`${base}/covers/:id/:variant`, ({ params }) =>
      reader.hasCover(params.id)
        ? coverImage(params.id)
        : problem(404, 'Not Found', 'Cover not found'),
    ),

    http.get(
      `${base}/meta`,
      () =>
        new HttpResponse('<title>uyepress</title>', { headers: { 'Content-Type': 'text/html' } }),
    ),
  ];
}

function albumHandlers(baseUrl: string) {
  const albums = `${baseUrl}/api/v1/albums`;
  const albumUrl = (request: Request): string => new URL(request.url).searchParams.get('url') ?? '';
  return [
    http.get(`${albums}/tracks`, ({ request }) => {
      const album = findAlbum(albumUrl(request));
      return album === undefined
        ? failureResponse({
            status: 422,
            type: 'unsupported-album-url',
            detail: 'Expected a https://open.spotify.com or https://*.bandcamp.com album link',
          })
        : HttpResponse.json(album);
    }),

    http.get<{ id: string }>(`${albums}/tracks/:id/stream`, ({ params, request }) => {
      const track = findAlbum(albumUrl(request))?.tracks.find(({ id }) => id === params.id);
      return track?.playable === true && track.uri === null
        ? HttpResponse.json({ url: silence(track.duration_seconds) })
        : failureResponse({
            status: 404,
            type: 'track-not-playable',
            detail: 'The track has no stream',
          });
    }),

    http.get(`${albums}/spotify-client`, () =>
      HttpResponse.json({ client_id: 'mock-spotify-client' }),
    ),
  ];
}

function publishingHandlers(
  publishing: PublishingDb,
  baseUrl: string,
  json: (request: Request) => Promise<unknown>,
) {
  const reviews = `${baseUrl}/api/v1/reviews`;
  return [
    http.post(`${baseUrl}/api/v1/render`, async ({ request }) => {
      const body = apiSchemas.zRenderRequest.safeParse(await json(request));
      return body.success ? respond(publishing.preview(body.data)) : invalidBody();
    }),

    http.get<{ id: string }>(`${reviews}/:id/render`, ({ params }) =>
      respond(publishing.render(params.id)),
    ),

    http.post<{ id: string }>(`${reviews}/:id/publish`, async ({ params, request }) => {
      const body = apiSchemas.zPublishRequest.safeParse(await json(request));
      return body.success
        ? respond(publishing.publish(params.id, body.data.channel_id, body.data.silent))
        : invalidBody();
    }),

    http.post<{ id: string }>(`${reviews}/:id/schedule`, async ({ params, request }) => {
      const body = apiSchemas.zScheduleRequest.safeParse(await json(request));
      return body.success
        ? respond(
            publishing.schedule(params.id, body.data.channel_id, body.data.at, body.data.silent),
          )
        : invalidBody();
    }),

    http.delete<{ id: string }>(`${reviews}/:id/schedule`, ({ params }) =>
      respond(publishing.unschedule(params.id)),
    ),

    http.post<{ id: string }>(`${reviews}/:id/test-send`, async ({ params, request }) => {
      const body = apiSchemas.zTestSendRequest.safeParse(await json(request));
      return body.success
        ? respond(publishing.testSend(params.id, body.data.channel_id))
        : invalidBody();
    }),

    http.post<{ id: string }>(`${reviews}/:id/update-post`, ({ params }) =>
      respond(publishing.updatePost(params.id)),
    ),
  ];
}
