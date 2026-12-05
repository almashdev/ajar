// The server's own request errors (kit 0.2.0; reference platform release 50, 4701): Next's onRequestError hands each
// one here, and the business writes it with app.site_error_log({kind: 'server', ...}) (sql/site-errors.sql.tmpl).
// Not-found and redirect signals are control flow, not errors, and are left out. The path never keeps a query string.

const CONTROL = /^(NEXT_NOT_FOUND|NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/;

export interface SiteErrorRow { kind: 'server' | 'crash'; path: string; message: string; digest?: string }

/** The row for one server error, or null when it is a framework signal. */
export function serverErrorRow(err: unknown, request: { path?: string | null }): SiteErrorRow | null {
  const e = err as { message?: unknown; digest?: unknown } | null;
  const digest = typeof e?.digest === 'string' ? e.digest : undefined;
  const message = typeof e?.message === 'string' && e.message.trim() ? e.message.trim() : 'Server error';
  if ((digest && CONTROL.test(digest)) || CONTROL.test(message)) return null;
  const path = (request.path ?? '/').split(/[?#]/)[0] || '/';
  return { kind: 'server', path: path.slice(0, 300), message: message.slice(0, 500), ...(digest ? { digest: digest.slice(0, 100) } : {}) };
}
