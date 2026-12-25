import { llmsFull } from '@almash/kit/src/seo/llms.ts';
import { llmsFacts } from '@/server/llms';

export const dynamic = 'force-dynamic';
export const GET = async () => new Response(llmsFull(await llmsFacts()), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
