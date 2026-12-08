import { http, HttpResponse } from 'msw';

import { apiSchemas } from '@/shared/api';

import { createReviewsDb } from './reviews-db';
import type { ReviewsDb } from './reviews-db';

const PROBLEM = { 'Content-Type': 'application/problem+json' };

function problem(status: number, title: string, detail?: unknown): Response {
  return HttpResponse.json(
    { type: 'about:blank', title, status, detail },
    { status, headers: PROBLEM },
  );
}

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
export function createHandlers(db: ReviewsDb = createReviewsDb(), baseUrl = '') {
  const reviews = `${baseUrl}/api/v1/reviews`;
  return [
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
      return HttpResponse.json(db.create(body.data.artist.trim(), body.data.album.trim()), {
        status: 201,
      });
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

    // Keep last: API routes without a mock answer like the backend does for unknown routes.
    http.all(`${baseUrl}/api/*`, () => problem(404, 'Not Found', 'No mock handler for this route')),
  ];
}
