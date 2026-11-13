import { env } from '@/lib/env';

// The IndexNow key file search engines fetch to confirm the key belongs to this site.
export const dynamic = 'force-dynamic';
export const GET = () => (env('INDEXNOW_KEY') ? new Response(env('INDEXNOW_KEY')!, { headers: { 'content-type': 'text/plain' } }) : new Response('Not found', { status: 404 }));
