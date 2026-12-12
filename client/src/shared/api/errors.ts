import type { Problem } from './generated';

/** HTTP error response; carries RFC 9457 problem details when the backend sends them. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly problem: Problem | undefined;
  readonly requestId: string | undefined;
  /** Seconds to wait before retrying, from the `Retry-After` header. */
  readonly retryAfter: number | undefined;

  constructor(
    status: number,
    problem: Problem | undefined,
    requestId: string | undefined,
    retryAfter?: number,
  ) {
    super(problem?.title ?? `Request failed with status ${String(status)}`);
    this.status = status;
    this.problem = problem;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }
}

/** Prefix of the backend's problem types; the rest names the error, such as `channel-access`. */
const PROBLEM_TYPE_PREFIX = 'urn:uyepress:problem:';

/** Returns the backend problem type of an API error without its URN prefix. */
export function getProblemType(error: unknown): string | undefined {
  const type = error instanceof ApiError ? error.problem?.type : undefined;
  return type?.startsWith(PROBLEM_TYPE_PREFIX) === true
    ? type.slice(PROBLEM_TYPE_PREFIX.length)
    : undefined;
}

/** Parses a `Retry-After` header given in seconds. */
export function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value.trim())) {
    return undefined;
  }
  return Number(value.trim());
}

/** Narrows `error` to an `ApiError`, optionally with a specific status. */
export function isApiError(error: unknown, status?: number): error is ApiError {
  return error instanceof ApiError && (status === undefined || error.status === status);
}

/** Request that got no response: offline, DNS, CORS, or an aborted connection. */
export class NetworkError extends Error {
  override readonly name = 'NetworkError';

  constructor(cause: unknown) {
    super('Network request failed', { cause });
  }
}

const TRANSIENT_STATUSES = new Set([408, 429]);

/** Whether repeating the request may succeed: no response, a timeout, rate limiting, or a server error. */
export function isTransientError(error: unknown): boolean {
  if (error instanceof NetworkError) {
    return true;
  }
  return error instanceof ApiError && (error.status >= 500 || TRANSIENT_STATUSES.has(error.status));
}

/** Describes a failure in words that can be shown to the user. */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const detail = error.problem?.detail;
    return typeof detail === 'string' && detail !== '' ? detail : error.message;
  }
  if (error instanceof NetworkError) {
    return 'Could not reach the server. Check your connection and try again.';
  }
  return 'Something unexpected happened. Try again later.';
}
