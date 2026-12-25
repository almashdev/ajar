// Loaded before the server (node --import): Airwallex's API answers from here, so a signed refund or dispute message can go
// through the real webhook route (REQ-057). Every other address is fetched as usual.
const real = globalThis.fetch;
const answer = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (input, init) => {
  const u = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  if (!/(^|\.)airwallex\.com$/.test(u.hostname)) return real(input, init);
  if (u.pathname.endsWith('/authentication/login')) return answer({ token: 'test', expires_at: new Date(Date.now() + 1_500_000).toISOString() });
  if (u.pathname.endsWith('/refunds')) return answer({ has_more: false, items: [{ id: 'rfd_e2e', payment_intent_id: 'int_e2e', amount: 40, currency: 'CAD', status: 'SETTLED', metadata: {} }] });
  if (u.pathname.includes('dispute')) return answer({ has_more: false, items: [{ id: 'dsp_e2e', payment_intent_id: 'int_e2e', amount: 90, currency: 'CAD', status: 'REQUIRES_RESPONSE', reason: { type: 'FRAUD' } }] });
  return new Response('{}', { status: 404 });
};
