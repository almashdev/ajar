// SMS and voice through a Twilio-compatible HTTP API (Quo and others can sit behind the same shape). Server only.
export interface SmsConfig { accountSid: string; authToken: string; from: string; baseUrl?: string }
export type SmsResult = { id: string } | { error: string; kind: 'bad_number' | 'throttle' | 'account' };

/** North American numbers to E.164 (+14165550142); null when it cannot be one. Other countries must arrive with +. */
export function e164(raw: string, defaultCountry = '1'): string | null {
  const t = raw.trim();
  const digits = t.replace(/\D/g, '');
  if (t.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (defaultCountry === '1') {
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return null;
  }
  return digits.length >= 7 && digits.length <= 12 ? `+${defaultCountry}${digits}` : null;
}

/** 160 characters per segment (70 with non-GSM characters); a quick estimate for the cost line in the staff UI. */
export const smsSegments = (body: string): number => { const per = /^[\x20-\x7e\n]*$/.test(body) ? 160 : 70; return Math.max(1, Math.ceil(body.length / (body.length > per ? per - 7 : per))); };

export async function smsSend(c: SmsConfig, to: string, body: string, fetcher: typeof fetch = fetch): Promise<SmsResult> {
  const num = e164(to);
  if (!num) return { error: 'That phone number does not look right.', kind: 'bad_number' };
  const r = await fetcher(`${c.baseUrl ?? 'https://api.twilio.com'}/2010-04-01/Accounts/${encodeURIComponent(c.accountSid)}/Messages.json`, {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${c.accountSid}:${c.authToken}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: num, From: c.from, Body: body }).toString()
  });
  const j = (await r.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
  if (r.ok && j.sid) return { id: j.sid };
  return { error: j.message ?? `sms provider answered ${r.status}`, kind: r.status === 429 ? 'throttle' : j.code === 21211 || j.code === 21614 ? 'bad_number' : 'account' };
}

export class FakeSms {
  sent: Array<{ to: string; body: string }> = [];
  async send(to: string, body: string): Promise<SmsResult> { const n = e164(to); if (!n) return { error: 'bad number', kind: 'bad_number' }; this.sent.push({ to: n, body }); return { id: `fake-sms-${this.sent.length}` }; }
}
