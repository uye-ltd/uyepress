import { http, HttpResponse } from 'msw';

const PROBLEM = { 'Content-Type': 'application/problem+json' };

function problem(status: number, title: string, detail?: unknown): Response {
  return HttpResponse.json(
    { type: 'about:blank', title, status, detail },
    { status, headers: PROBLEM },
  );
}

/** Handlers implementing the API contract from `openapi/openapi.json`. */
export function createHandlers(baseUrl = '') {
  return [
    // Keep last: API routes without a mock answer like the backend does for unknown routes.
    http.all(`${baseUrl}/api/*`, () => problem(404, 'Not Found', 'No mock handler for this route')),
  ];
}
