// The server's own request errors (0088; ported from carmacars release 50, 4701): kept as site errors, one To do per
// error, read by self-healing. Not-found and redirect signals are left out (kit serverErrorRow).
export async function onRequestError(err: unknown, request: { path?: string }) {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { serverErrorRow } = await import('@almash/kit/src/client-error/server.ts');
  const row = serverErrorRow(err, request);
  if (!row) return;
  const { api } = await import('@/lib/db/repo');
  await api('site_error_log', row as unknown as Record<string, unknown>).catch(() => {});
}
