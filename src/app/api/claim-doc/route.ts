import { RULES } from '@almash/kit/src/security/upload.ts';
import { withinLimit } from '@/server/account';
import { saveClaimDoc } from '@/server/claim';

// A document for a claim, from the page "Claim this business" (a server action takes 2 MB only). The key came with the answer of
// the form; the type is read from the bytes and the storage key is built on the server.
export const dynamic = 'force-dynamic';
const no = (message: string, status: number) => Response.json({ ok: false, message }, { status });
export async function POST(req: Request) {
  if (Number(req.headers.get('content-length') ?? 0) > RULES.document.maxBytes + 4096) return no('That file is over 10 MB.', 413);
  if (!(await withinLimit('claim-doc', 10, '1 hour'))) return no('Too many tries. Wait a few minutes.', 429);
  try { const r = await saveClaimDoc(req.headers.get('x-claim-key') ?? '', new Uint8Array(await req.arrayBuffer())); return Response.json(r, { status: r.ok ? 200 : 422 }); }
  catch { return no('The file did not arrive. Try again.', 400); }
}
