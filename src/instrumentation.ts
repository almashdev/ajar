// How long each staff page takes to open (0281, kit page-time): the pattern of its address and the milliseconds, no person. Admin gets one To do a day at most.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { watchPages } = await import('@almash/kit/page-time');
    watchPages({ save: async (rows) => (await (await import('@/lib/db/repo')).repo()).rpc('page_time_add', { p: rows }, { schema: 'app', context: { job: 'page_time' } }) });
  }
}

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
