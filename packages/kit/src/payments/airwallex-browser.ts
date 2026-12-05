import { readDropInToken, type DropInToken } from './airwallex-token.ts';

// The browser side of Airwallex's Drop-in element (REQ-064, ported from CarmaCars REQ-741): card, Apple Pay and Google Pay
// in Airwallex's own frames, in a dialog that opens when the person presses Pay, so the card number never touches the
// business's pages. The business's confirm route (airwallex-routes.ts) reads the payment again from Airwallex before
// anything is recorded. Browser only: import it from a client component.

interface AwxElement { mount(id: string | HTMLElement): void; destroy?(): void; on(e: string, h: (ev: { detail?: Record<string, unknown> }) => void): void }
declare global {
  interface Window { AirwallexComponentsSDK?: { init(o: Record<string, unknown>): Promise<unknown>; createElement(type: 'dropIn', o: Record<string, unknown>): Promise<AwxElement> } }
}

export const AIRWALLEX_JS = 'https://static.airwallex.com/components/sdk/v1/index.js';
let loading: Promise<void> | null = null;
let inited: string | null = null;

export function loadAirwallex(env: DropInToken['env']): Promise<void> {
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = AIRWALLEX_JS;
    const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
    if (nonce) s.nonce = nonce;
    s.onload = () => (window.AirwallexComponentsSDK ? resolve() : reject(new Error('Airwallex did not load')));
    s.onerror = () => { loading = null; reject(new Error('Airwallex did not load')); };
    document.head.appendChild(s);
  });
  return loading.then(async () => {
    if (inited === env) return;
    await window.AirwallexComponentsSDK!.init({ env, enabledElements: ['payments'], locale: 'en' });
    inited = env;
  });
}

export interface AirwallexLook {
  /** The brand name in the wallet sheets and the dialog note. */
  brand: string;
  /** The brand's main colour, as #RRGGBB. */
  color: string;
  /** Card only (no Apple Pay or Google Pay), e.g. credit coverage that needs the physical card. */
  cardOnly?: boolean;
  /** Where the business confirms the payment on its server. */
  confirmPath?: string;
}
export interface AirwallexResult { ok: boolean; id?: string; status?: string; error?: string }

const CLOSED = 'The payment window was closed. Nothing was charged.';

/** Opens the Drop-in for this token (the clientSecret of a started payment) and confirms its answer on the server. */
export async function payWithAirwallex(token: string, look: AirwallexLook): Promise<AirwallexResult> {
  const t = readDropInToken(token);
  if (!t) return { ok: false, error: 'The payment form is out of date. Reload the page: nothing was charged.' };
  await loadAirwallex(t.env);
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'awx-pay-h');
  dialog.dataset.testid = 'airwallex-dialog';
  const head = document.createElement('div');
  const h = document.createElement('h2');
  h.id = 'awx-pay-h';
  h.textContent = 'Pay securely';
  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '×';
  head.append(h, close);
  const note = document.createElement('p');
  note.textContent = `${look.cardOnly ? 'Card' : 'Card, Apple Pay or Google Pay'}, in Airwallex's secure form. ${look.brand} never sees your card number.`;
  const mount = document.createElement('div');
  mount.id = `awx-dropin-${t.intent}`;
  dialog.append(head, note, mount);
  document.body.appendChild(dialog);
  dialog.showModal();
  const consent = t.save && t.customer ? { customer_id: t.customer, payment_consent: { next_triggered_by: 'merchant', merchant_trigger_reason: 'unscheduled' } } : {};
  let el: AwxElement | null = null;
  const done = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
    let over = false;
    const finish = (r: { ok: boolean; error?: string }) => { if (!over) { over = true; resolve(r); } };
    close.onclick = () => finish({ ok: false, error: CLOSED });
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish({ ok: false, error: CLOSED }); });
    window.AirwallexComponentsSDK!.createElement('dropIn', {
      intent_id: t.intent, client_secret: t.secret, currency: t.currency, ...consent,
      autoCapture: t.mode === 'auto', ...(t.mode === 'preauth' ? { authorizationType: 'pre_auth' } : {}),
      methods: look.cardOnly ? ['card'] : ['card', 'applepay', 'googlepay'],
      applePayRequestOptions: { countryCode: 'CA', totalPriceLabel: look.brand }, googlePayRequestOptions: { countryCode: 'CA', merchantInfo: { merchantName: look.brand } },
      appearance: { mode: 'light', variables: { colorBrand: look.color, colorText: '#000000' } }, layout: { type: 'accordion' }
    }).then((e) => {
      el = e;
      e.mount(mount);
      e.on('success', () => finish({ ok: true }));
      // a declined card is shown inside the Drop-in, which lets the person try another: the dialog stays open
      e.on('error', (ev) => {
        if (/client.?secret|expired/i.test(String((ev.detail?.error as { message?: string } | undefined)?.message ?? ''))) finish({ ok: false, error: 'The payment form timed out. Reload the page and pay again: nothing was charged.' });
      });
    }).catch(() => finish({ ok: false, error: 'The payment form did not load. Reload the page: nothing was charged.' }));
  });
  try { (el as AwxElement | null)?.destroy?.(); } catch { /* already gone */ }
  dialog.close();
  dialog.remove();
  if (!done.ok) return { ok: false, error: done.error };
  const r = await fetch(look.confirmPath ?? '/api/payments/airwallex/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent: t.intent }), credentials: 'same-origin' });
  const b = (await r.json().catch(() => ({ ok: false }))) as { ok: boolean; id?: string; status?: string; error?: string };
  return b.ok && b.id ? { ok: true, id: b.id, status: b.status } : { ok: false, error: b.error ?? 'We could not confirm the card yet. Wait a moment and reload the page: you are never charged twice.' };
}
