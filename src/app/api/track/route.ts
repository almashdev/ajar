import { pageField } from '@almash/kit/track';
import { api } from '@/lib/db/repo';
import { visitorKey, withinLimit } from '@/server/account';
import { seeVisit } from '@/server/live-map';

// First-party signals, and the Live map's signs of life (a page opened, a beat every 45 seconds, the page closed). Bots are dropped; each visitor key may send 240 events an hour.
export const dynamic = 'force-dynamic';
const KINDS = new Set(['page_view', 'browse', 'search', 'form_started', 'contact_click', 'cta_click', 'game_shown', 'game_claimed', 'request_started']);
export async function POST(req: Request) {
  const ua = req.headers.get('user-agent') ?? '';
  if (!ua || /bot\b|bot\/|crawler|spider|slurp|headless/i.test(ua)) return new Response(null, { status: 204 });
  let b: { kind?: string; sid?: string; path?: string; referrer?: string | null; utm?: Record<string, string>; detail?: Record<string, string> };
  try { const raw = await req.text(); if (raw.length > 2000) return new Response(null, { status: 204 }); b = JSON.parse(raw); } catch { return new Response(null, { status: 204 }); }
  if (b.kind === 'beat' || b.kind === 'end') { await seeVisit(req.headers, b.kind, b); return new Response(null, { status: 204 }); }
  if (!b.kind || !KINDS.has(b.kind) || typeof b.path !== 'string' || !b.path.startsWith('/')) return new Response(null, { status: 204 });
  const visitor = await visitorKey();
  if (await withinLimit('track', 240, '1 hour', visitor)) await Promise.all([b.kind === 'page_view' ? seeVisit(req.headers, 'page', b) : null, api('track', { visitor, kind: b.kind, path: pageField(b.path, 500), referrer: pageField(b.referrer) ?? null, utm: b.utm ?? {}, detail: b.detail ?? {} }).catch(() => null)]);
  return new Response(null, { status: 204 });
}
