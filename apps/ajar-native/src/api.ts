// The Ajar API client (server contract: src/features/mobile/contract.ts in the site). Pure TypeScript: no React Native
// import, so it runs under node --test. The token is passed in; storage is session.ts's job.

export const API_VERSION = 1;
export type ApiError = { ok: false; error: string; code: 'auth' | 'not_found' | 'refused' | 'rate' | 'bad_request' | 'update_app' | 'offline' };
export type Answer<T> = { ok: true; data: T } | ApiError;

export interface Me { id: string; name: string; first: string; email: string; verified: boolean; lister_status: string; unread: number; terms_notice: { id: number; title: string; summary: string; url: string } | null; data_checks: Array<{ code: string; level: 'block' | 'warn'; title: string; body: string; fix_url: string; fix_label: string }> }
export interface Row { id: string; slug: string; title: string; price_day_cents: number; place: string; photo: { key: string; alt: string } | null; km: number | null }
export interface Update { id: string; title: string; body: string | null; url: string | null; at: string; new: boolean }
export interface Meta { /** the line people call, where the site has one (a site before Dec 25 does not say) */ phone?: string | null; version: number; min_build: number; site: string; help: string; privacy: string; terms: string; delete_account: string }

type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json: () => Promise<unknown> }>;

export function createApi(base: string, build: number, getToken: () => Promise<string | null>, f: Fetch = fetch as unknown as Fetch) {
  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Answer<T>> {
    const token = await getToken();
    const headers: Record<string, string> = { accept: 'application/json', 'x-ajar-build': String(build) };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    try {
      const r = await f(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      const j = (await r.json().catch(() => null)) as Answer<T> | null;
      if (j && typeof j === 'object' && 'ok' in j) return j;
      return { ok: false, code: 'refused', error: 'Something went wrong. Try again.' };
    } catch {
      return { ok: false, code: 'offline', error: 'No connection. Check your signal and try again.' };
    }
  }
  const q = (o: Record<string, string | number | null | undefined>) => {
    const p = Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
    return p.length ? `?${p.join('&')}` : '';
  };
  const seg = (s: string) => encodeURIComponent(s);
  return {
    meta: () => call<Meta>('GET', '/meta'),
    signIn: (email: string, password: string, platform: 'ios' | 'android', device: string) => call<{ token: string; expires_in_days: number }>('POST', '/auth/sign-in', { email, password, platform, device }),
    signOut: () => call<Record<string, never>>('POST', '/auth/sign-out', {}),
    me: () => call<Me>('GET', '/me'),
    search: (o: { q?: string; category?: string; near?: string; sort?: 'newest' | 'distance'; lat?: number | null; lng?: number | null }) => call<{ rows: Row[] }>('GET', `/search${q(o)}`),
    listing: (slug: string) => call<Record<string, unknown> & { title: string }>('GET', `/listings/${seg(slug)}`),
    home: () => call<{ listings: Row[]; received: Array<Record<string, unknown>>; sent: Array<Record<string, unknown>> }>('GET', '/home'),
    request: (id: string) => call<Record<string, unknown>>('GET', `/requests/${seg(id)}`),
    updates: (markRead = false) => call<{ unread: number; rows: Update[] }>('GET', `/updates${q({ limit: 30, mark_read: markRead ? 1 : null })}`),
    notifications: () => call<{ types: Array<{ code: string; label: string; locked: boolean; email: boolean; push: boolean; text: boolean }>; frequency: string; quiet_on: boolean; quiet_from: string; quiet_until: string }>('GET', '/notifications'),
    saveNotifications: (b: { types: Record<string, { email: boolean; push: boolean; text: boolean }>; frequency: string; quiet_on: boolean; quiet_from: string; quiet_until: string }) => call<Record<string, never>>('POST', '/notifications', b),
    termsAck: (id: number) => call<Record<string, never>>('POST', '/terms/ack', { id }),
    pushRegister: (token: string, platform: 'ios' | 'android', device: string) => call<Record<string, never>>('POST', '/push', { token, platform, device }),
    pushRemove: (token: string | null) => call<Record<string, never>>('POST', '/push/remove', { token })
  };
}
export type Api = ReturnType<typeof createApi>;

/** Money in cents as the site shows it (CAD by default). */
export const money = (cents: number, currency = 'CAD') => new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format((cents || 0) / 100);
