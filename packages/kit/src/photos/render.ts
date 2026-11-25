// Photo renders (kit photos; reference platform release 48 AN 3150, release 50 3700): a business's real photos (a
// listing's, a product's) get one studio look made by an image model, behind a gate. The rules:
//   - the real photo stays visible until its render passes the gate (the gallery shows the render only when passed);
//   - each render is tried at most 3 times; a try that times out (the claim's lock ran out) counts as a try, so nothing
//     loops for ever; after the third failed try the photo is flagged with the reason for staff (Make again resets it);
//   - a refused render goes to redo without resetting its tries;
//   - spend is capped: at most `daily` renders a day (the settings row), and none with no provider configured;
//   - sensitive photos (check-in, check-out, evidence, people) are never sent outside.
// The database side is sql/photo-render.sql.tmpl. Pure apart from the providers and the store it is given.

export type RenderOut = { ok: true; bytes: Uint8Array; contentType: string; provider?: string } | { ok: false; reason: string; message: string; provider?: string };
export interface RenderImage { bytes: Uint8Array; contentType: string; sensitive?: boolean }
export interface RenderRequest { images: RenderImage[]; prompt: string; photoId: string; tries?: number }
export interface RenderProvider { readonly name: string; can(r: RenderRequest): boolean; make(r: RenderRequest): Promise<RenderOut> }

/** The first provider that can take the request and makes the photo; else the last provider's failure. */
export async function renderChain(providers: RenderProvider[], r: RenderRequest): Promise<RenderOut> {
  let last: RenderOut = { ok: false, reason: 'not_enabled', message: 'No image model can make this photo' };
  for (const p of providers) {
    if (!p.can(r)) continue;
    const out = await p.make(r).catch((e: unknown): RenderOut => ({ ok: false, reason: 'error', message: e instanceof Error ? e.message : String(e) }));
    if (out.ok) return { ...out, provider: p.name };
    last = { ...out, provider: p.name };
  }
  return last;
}

/** Only the photos that may go to an outside model. */
export const nonSensitive = (r: RenderRequest): RenderRequest => ({ ...r, images: r.images.filter((i) => !i.sensitive) });

/** An outside image model given only the non-sensitive photos (`make` is the business's gated call). */
export function outsideRender(name: string, make: (r: RenderRequest) => Promise<RenderOut>): RenderProvider {
  return { name, can: (r) => nonSensitive(r).images.length > 0, make: (r) => make(nonSensitive(r)) };
}

/** Image size from its first bytes (PNG, JPEG, WebP), or null. */
export function imageSize(b: Uint8Array): { w: number; h: number; type: string } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length > 24) return { type: 'image/png', w: (b[16]! << 24 | b[17]! << 16 | b[18]! << 8 | b[19]!) >>> 0, h: (b[20]! << 24 | b[21]! << 16 | b[22]! << 8 | b[23]!) >>> 0 };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1]!;
      const len = (b[i + 2]! << 8) | b[i + 3]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { type: 'image/jpeg', h: (b[i + 5]! << 8) | b[i + 6]!, w: (b[i + 7]! << 8) | b[i + 8]! };
      i += 2 + len;
    }
    return null;
  }
  if (b[0] === 0x52 && b[8] === 0x57 && b.length > 30) {
    const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (chunk === 'VP8X') return { type: 'image/webp', w: 1 + (b[24]! | b[25]! << 8 | b[26]! << 16), h: 1 + (b[27]! | b[28]! << 8 | b[29]! << 16) };
    if (chunk === 'VP8 ') return { type: 'image/webp', w: (b[26]! | b[27]! << 8) & 0x3fff, h: (b[28]! | b[29]! << 8) & 0x3fff };
    if (chunk === 'VP8L') { const v = b[21]! | b[22]! << 8 | b[23]! << 16 | b[24]! << 24; return { type: 'image/webp', w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}

/** The gate: a render is shown only when it is a real image of a usable size and shape, close to the source's shape,
 *  and the business's own check (an optional model or rule) passes it. */
export async function gate(out: Uint8Array, source: { w: number; h: number } | null, o: { minSide?: number; check?: (b: Uint8Array) => Promise<{ ok: boolean; reason?: string }> } = {}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const s = imageSize(out);
  if (!s || out.length < 2000) return { ok: false, reason: 'not_an_image' };
  if (Math.min(s.w, s.h) < (o.minSide ?? 600)) return { ok: false, reason: 'too_small' };
  if (source && source.w > 0 && source.h > 0) {
    const a = s.w / s.h, b = source.w / source.h;
    if (Math.abs(a - b) / b > 0.35) return { ok: false, reason: 'wrong_shape' };
  }
  if (o.check) { const c = await o.check(out); if (!c.ok) return { ok: false, reason: c.reason ?? 'refused' }; }
  return { ok: true };
}

// ---------------------------------------------------------------- the worker, run from the business's tick
export interface RenderJob { id: string; source_key: string; content_type: string; tries: number; prompt: string; sensitive: boolean }
export interface RenderDb { rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> }
export interface RenderStore { get(key: string): Promise<Uint8Array | null>; put(key: string, bytes: Uint8Array, contentType: string): Promise<void> }
export interface RenderRun { claimed: number; passed: number; refused: number; failed: number }

/** One pass: claim due photos (the database counts each claim as a try and frees stale ones), render, gate, store,
 *  record. A provider-less build claims nothing (no spend, the real photos stay). */
export async function runPhotoRenders(db: RenderDb, store: RenderStore, providers: RenderProvider[], o: { limit?: number; keyOf: (job: RenderJob, ext: string) => string; minSide?: number; check?: (b: Uint8Array) => Promise<{ ok: boolean; reason?: string }> }): Promise<RenderRun> {
  const out: RenderRun = { claimed: 0, passed: 0, refused: 0, failed: 0 };
  if (!providers.length) return out;
  const jobs = (await db.rpc<RenderJob[]>('photo_render_claim', { p_limit: o.limit ?? 4 })) ?? [];
  for (const j of jobs) {
    out.claimed++;
    try {
      const src = await store.get(j.source_key);
      if (!src) { await db.rpc('photo_render_result', { p_id: j.id, p: { ok: false, reason: 'source_missing' } }); out.failed++; continue; }
      const r = await renderChain(providers, { images: [{ bytes: src, contentType: j.content_type, sensitive: j.sensitive }], prompt: j.prompt, photoId: j.id, tries: j.tries - 1 });
      if (!r.ok) { await db.rpc('photo_render_result', { p_id: j.id, p: { ok: false, reason: r.reason, provider: r.provider ?? null } }); out.failed++; continue; }
      const g = await gate(r.bytes, imageSize(src), { minSide: o.minSide, check: o.check });
      if (!g.ok) { await db.rpc('photo_render_result', { p_id: j.id, p: { ok: false, refused: true, reason: g.reason, provider: r.provider ?? null } }); out.refused++; continue; }
      const ext = r.contentType === 'image/png' ? 'png' : r.contentType === 'image/webp' ? 'webp' : 'jpg';
      const key = o.keyOf(j, ext);
      await store.put(key, r.bytes, r.contentType);
      await db.rpc('photo_render_result', { p_id: j.id, p: { ok: true, key, content_type: r.contentType, bytes: r.bytes.length, provider: r.provider ?? null } });
      out.passed++;
    } catch (e) {
      out.failed++;
      await db.rpc('photo_render_result', { p_id: j.id, p: { ok: false, reason: 'error', message: e instanceof Error ? e.message.slice(0, 200) : 'error' } }).catch(() => undefined);
    }
  }
  return out;
}
