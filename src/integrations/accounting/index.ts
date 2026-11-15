import 'server-only';
import { env, isProd } from '@/lib/env';
import { xeroId, xeroRequest, type AcctCodes, type AcctPayload } from '@/lib/accounting';

// Accounting sync (YP-39). Xero through a custom connection (client id and secret in the server's environment only,
// no tokens in the database); QuickBooks needs its keys set the same way. Outside production, or with
// ACCOUNTING_MODE=fake, nothing leaves the server: the fake keeps what it was given so tests can read it.
export type AcctResult = { status: 'sent'; external_id: string } | { status: 'failed'; error: string };
export const fakeBooks: AcctPayload[] = [];
export const acctMode = (): 'live' | 'fake' => (env('ACCOUNTING_MODE') === 'fake' || (!isProd() && env('ACCOUNTING_MODE') !== 'live') ? 'fake' : 'live');
export const acctKeys = (provider: string | null | undefined): boolean => provider === 'xero' ? Boolean(env('XERO_CLIENT_ID') && env('XERO_CLIENT_SECRET'))
  : provider === 'quickbooks' ? Boolean(env('QBO_REALM_ID') && env('QBO_ACCESS_TOKEN')) : false;
const codes = (): AcctCodes => ({ sales: env('ACCT_CODE_SALES') ?? '200', fees: env('ACCT_CODE_FEES') ?? '260', payouts: env('ACCT_CODE_PAYOUTS') ?? '310', tax: env('ACCT_CODE_TAX') ?? '820' });

let token: { value: string; until: number } | null = null;
async function xeroToken(): Promise<string> {
  if (token && token.until > Date.now() + 60_000) return token.value;
  const r = await fetch('https://identity.xero.com/connect/token', { method: 'POST', signal: AbortSignal.timeout(10_000), cache: 'no-store',
    headers: { authorization: `Basic ${Buffer.from(`${env('XERO_CLIENT_ID')}:${env('XERO_CLIENT_SECRET')}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials&scope=accounting.transactions%20accounting.contacts' });
  if (!r.ok) throw new Error(`Xero sign-in ${r.status}`);
  const j = (await r.json()) as { access_token: string; expires_in: number };
  token = { value: j.access_token, until: Date.now() + j.expires_in * 1000 };
  return token.value;
}

export async function pushToBooks(provider: string, p: AcctPayload): Promise<AcctResult> {
  try {
    if (acctMode() === 'fake') { xeroRequest(p, codes()); fakeBooks.push(p); return { status: 'sent', external_id: `fake-${p.ref}` }; }
    if (!acctKeys(provider)) return { status: 'failed', error: `The ${provider === 'xero' ? 'Xero' : 'QuickBooks'} keys are not set on the server yet.` };
    if (provider !== 'xero') return { status: 'failed', error: 'QuickBooks pushes are not switched on yet; export the month to XLSX from Reports meanwhile.' };
    const req = xeroRequest(p, codes());
    const r = await fetch(`https://api.xero.com/api.xro/2.0/${req.path}?summarizeErrors=true`, { method: 'PUT', signal: AbortSignal.timeout(15_000), cache: 'no-store',
      headers: { authorization: `Bearer ${await xeroToken()}`, 'content-type': 'application/json', accept: 'application/json', ...(env('XERO_TENANT_ID') ? { 'xero-tenant-id': env('XERO_TENANT_ID')! } : {}) },
      body: JSON.stringify(req.body) });
    const body = await r.json().catch(() => null);
    if (!r.ok) return { status: 'failed', error: `Xero ${r.status}: ${JSON.stringify(body).slice(0, 300)}` };
    return { status: 'sent', external_id: xeroId(body) ?? p.ref };
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message.slice(0, 300) : 'push failed' };
  }
}
