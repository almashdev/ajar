import { liveMap } from '@/server/live-map';

export const dynamic = 'force-dynamic';
export const GET = (req: Request) => liveMap.GET(req);
