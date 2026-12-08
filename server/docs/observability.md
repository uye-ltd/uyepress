# Observability and HTTP settings

Each HTTP request receives a UUID `X-Request-ID`. A valid incoming UUID is preserved; other values are replaced. The ID is bound to structlog context and returned in the response. Responses also include `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy` security headers. Access logs include method, route template (with router prefixes), status, duration, and client address; `/live` and `/ready` are not access-logged. Uvicorn's own access log is disabled, and unexpected exceptions are logged once as `unhandled_error` with the request ID. Set `UYEPRESS_LOG_FORMAT=console` for readable logs; it is the default in development.

`UYEPRESS_CORS_ORIGINS` and `UYEPRESS_ALLOWED_HOSTS` are JSON lists. By default, CORS allows no browser origins and trusted hosts allow localhost; localhost and 127.0.0.1 are always allowed. `UYEPRESS_CORS_ALLOW_CREDENTIALS` and `UYEPRESS_CORS_ALLOW_HEADERS` control credentialed requests and allowed headers, and `X-Request-ID` is exposed to browsers.

Errors use RFC 9457 `application/problem+json` bodies with `type`, `title`, `status`, `detail`, `instance`, and `request_id`; validation errors add an `errors` list. Unexpected errors become a generic 500 problem and are logged server-side. Swagger UI and OpenAPI are disabled in production unless `UYEPRESS_DOCS_ENABLED=true`.
