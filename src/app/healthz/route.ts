// Container health: the process answers. (The database check is /api/health.)
export const dynamic = 'force-dynamic';
export const GET = () => new Response('ok', { headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
