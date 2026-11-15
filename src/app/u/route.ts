import { open } from './[code]/route';

// The typed code from the scan page (/u?code=ABCD2345).
export const dynamic = 'force-dynamic';
export async function GET(req: Request) { return open(req, new URL(req.url).searchParams.get('code') ?? ''); }
