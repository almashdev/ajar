import { clientErrorKind, withPart } from '@almash/kit/src/client-error/index.ts';
import { maskPersonal } from '@almash/kit/security';
import { pageField } from '@almash/kit/track';
import { api } from '@/lib/db/repo';
import { appUrl } from '@/lib/env';
import { withinLimit } from '@/server/account';

// Errors seen in a browser or in the phone app: a card form that could not open, a screen that failed to draw. Only a real
// crash (kit clientErrorKind) is kept, in the site error log, with anything personal masked. Always answers 204.
export const dynamic = 'force-dynamic';
const MAX = 8000;
export async function POST(req: Request) {
  const done = new Response(null, { status: 204 });
  try {
    if (Number(req.headers.get('content-length') ?? 0) > MAX) return done;
    const raw = await req.text();
    if (raw.length > MAX) return done;
    const b = JSON.parse(raw) as { message?: unknown; path?: unknown; stack?: unknown; digest?: unknown };
    if (typeof b?.message !== 'string' || !b.message.trim()) return done;
    const stack = typeof b.stack === 'string' ? b.stack : null;
    if (clientErrorKind({ message: b.message, stack, origin: appUrl() }) !== 'crash') return done;
    if (!(await withinLimit('client_error', 20, '1 hour'))) return done;
    await api('site_error_log', { kind: 'crash', path: pageField(b.path) || '/', message: withPart(maskPersonal(b.message), stack, appUrl()), digest: typeof b.digest === 'string' ? b.digest.slice(0, 100) : undefined });
  } catch { /* never an error for the visitor */ }
  return done;
}
