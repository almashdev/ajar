import 'server-only';
import { outsideRender, type RenderOut, type RenderProvider, type RenderRequest } from '@almash/kit/photos';
import { env } from '@/lib/env';

// The image model behind the listing photo renders (kit photos; reference platform release 48 AN 3150, release 50 3700):
// Google AI Studio's image editing (generateContent, image in, image out). The key is GEMINI_API_KEY, sent in a header,
// never in the address. No key: no provider, so nothing is claimed and nothing is spent; the real photos stay.
export const GEMINI_DEFAULT_MODEL = 'gemini-2.5-flash-image';
const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');

export async function geminiEdit(o: { apiKey: string; model?: string; fetch?: typeof fetch; timeoutMs?: number }, r: RenderRequest): Promise<RenderOut> {
  const img = r.images[0];
  if (!img) return { ok: false, reason: 'no_subject', message: 'No photo to work from' };
  const model = (o.model ?? '').trim() || GEMINI_DEFAULT_MODEL;
  if (!/^[a-z0-9][a-z0-9.-]{2,80}$/.test(model)) return { ok: false, reason: 'model', message: 'The model name is not valid' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 45_000);
  let res: Response;
  let body: { error?: { message?: string; status?: string }; candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>; promptFeedback?: { blockReason?: string } } | null;
  try {
    res = await (o.fetch ?? fetch)(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': o.apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: r.prompt }, { inline_data: { mime_type: img.contentType, data: b64(img.bytes) } }] }], generationConfig: { responseModalities: ['IMAGE'] } })
    });
    body = await res.json().catch(() => null);
  } catch (e) {
    const aborted = e instanceof Error && (e.name === 'AbortError' || /abort/i.test(e.message));
    return { ok: false, reason: aborted ? 'timeout' : 'error', message: aborted ? 'No answer in time' : 'The image model could not be reached' };
  } finally { clearTimeout(timer); }
  if (!res.ok) {
    const msg = (body?.error?.message ?? `HTTP ${res.status}`).slice(0, 200);
    if (res.status === 429 || body?.error?.status === 'RESOURCE_EXHAUSTED') return { ok: false, reason: 'quota', message: msg };
    if ([403, 404].includes(res.status)) return { ok: false, reason: 'model', message: msg };
    return { ok: false, reason: res.status === 504 ? 'timeout' : 'error', message: msg };
  }
  for (const c of body?.candidates ?? []) for (const p of c.content?.parts ?? []) {
    const d = p.inlineData;
    if (d?.data && /^image\/(png|jpeg|webp)$/.test(d.mimeType ?? '')) return { ok: true, bytes: new Uint8Array(Buffer.from(d.data, 'base64')), contentType: d.mimeType! };
  }
  return { ok: false, reason: 'blocked', message: body?.promptFeedback?.blockReason ?? body?.candidates?.[0]?.finishReason ?? 'No image in the answer' };
}

/** The providers, in order; empty without a key (the renders wait, nothing is spent). */
export function renderProviders(): RenderProvider[] {
  const apiKey = env('GEMINI_API_KEY');
  if (!apiKey) return [];
  return [outsideRender('gemini', (r) => geminiEdit({ apiKey, model: env('GEMINI_IMAGE_MODEL') }, r))];
}
