// The staff side of passed on requests and shop invitations (app.d_sourcing: invites, requests).
export interface Invites { on: boolean; cap: number; limit: number; address: string; contact: string; from: string; reports: boolean; today: number; ready: number; turn: number; held: number; queued: number; sent: number; opened: number; claimed: number; bounced: number; complained: number; unsubscribed: number; no_email: number; why: Array<{ why: string; n: number }>; sample: { business: string; place: string; kinds: number; found_url: string | null } | null }
export interface Call { item_id: string; title: string; name: string; phone: string | null; slug: string; km: number | null }
export interface Passed { asked: number; passed_on: number; answered: number; waiting: number; calls: Array<{ chain_id: string; created_at: string; renter_first: string; title: string; start_date: string; end_date: string; message: string | null; request_id: string | null; shops: Call[] }> }
/** What still stops the invitations besides the switch itself; null: nothing. The database refuses for the same reasons. */
export const inviteBlock = (v: Pick<Invites, 'address' | 'contact' | 'reports' | 'ready' | 'sent'>): string | null =>
  v.address.trim().length < 15 ? 'write our mailing address in Settings, the law asks for it in every invitation.' : !v.contact?.trim() ? 'write the address for questions in Settings.'
    : !v.reports ? 'connect the bounce and complaint reports of Amazon SES, so sending can stop by itself.' : !v.ready && !v.sent ? 'no shop is ready yet. A shop is ready when its own page shows the address and has no note against commercial email.' : null;
/** The invitation numbers, for both views. */
export const inviteRows = (v: Invites): Array<[string, number]> => [['With their turn today', v.turn], ['Sent', v.sent], ['Opened the claim page', v.opened], ['Claimed', v.claimed], ['Bounced', v.bounced], ['Marked as unwanted', v.complained], ['Unsubscribed', v.unsubscribed]];
export const inviteState = (v: Invites): string => { const stop = inviteBlock(v), pace = `up to ${v.cap} today, growing to ${v.limit} a day`;
  return v.on ? (stop ? `The switch is on, but nothing is sent: ${stop}` : `Sending ${pace}. ${v.today} sent today.`) : `Off: nothing is sent. ${stop ? `Before you turn it on: ${stop}` : `Ready to start: ${pace}.`}`; };
export const whoWord = (s: Pick<Call, 'name' | 'title' | 'km'>) => `${s.name} (${s.title}${s.km === null ? '' : `, ${s.km} km`})`;
