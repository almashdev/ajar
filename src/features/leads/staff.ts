// The staff side of passed on requests and shop invitations (app.d_sourcing: invites, requests).
export interface Invites { on: boolean; cap: number; address: string; today: number; ready: number; held: number; sent: number; claimed: number; removed: number; no_email: number; why: Array<{ why: string; n: number }>; sample: { business: string; place: string; kinds: number; found_url: string | null } | null }
export interface Call { item_id: string; title: string; name: string; phone: string | null; slug: string; km: number | null }
export interface Passed { asked: number; passed_on: number; answered: number; waiting: number; calls: Array<{ chain_id: string; created_at: string; renter_first: string; title: string; start_date: string; end_date: string; message: string | null; request_id: string | null; shops: Call[] }> }
/** What still stops the invitations besides the switch itself; null: nothing. The database refuses for the same reasons. */
export const inviteBlock = (v: Pick<Invites, 'address' | 'ready' | 'sent'>): string | null =>
  v.address.trim().length < 15 ? 'write our mailing address in Settings, the law asks for it in every invitation.' : !v.ready && !v.sent ? 'no shop is ready yet. A shop is ready when its own page shows the address and has no note against commercial email.' : null;
export const whoWord = (s: Pick<Call, 'name' | 'title' | 'km'>) => `${s.name} (${s.title}${s.km === null ? '' : `, ${s.km} km`})`;
