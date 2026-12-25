import 'server-only';
import { env, isProd } from '@/lib/env';
import { ratesFromValet, type Rates } from '@/lib/fx';

// Daily exchange rates (YP-35): the Bank of Canada's public valet service (no key) in production, a fixed fake
// table elsewhere (tests and local runs make no outside calls). FX_SOURCE overrides, but the table is never used on the live
// site: when the bank does not answer there, the last saved rates stay.
export type FxMode = 'bank' | 'fake';
export const fxMode = (): FxMode => (isProd() || env('FX_SOURCE') === 'bank' ? 'bank' : 'fake');
// Canadian dollars per unit, round numbers for the fake only
const FAKE_CAD_PER: Record<string, string> = { USD: '1.40', EUR: '1.50', GBP: '1.75', AUD: '0.90', MXN: '0.075', AED: '0.38' };
export async function fetchRates(base: string, currencies: readonly string[]): Promise<Rates> {
  const series = [...new Set([...currencies, base])].filter((c) => /^[A-Z]{3}$/.test(c) && c !== 'CAD');
  if (!series.length) return {};
  if (fxMode() === 'fake') return ratesFromValet({ observations: [Object.fromEntries(series.filter((c) => FAKE_CAD_PER[c]).map((c) => [`FX${c}CAD`, { v: FAKE_CAD_PER[c] }]))] }, base, currencies);
  const r = await fetch(`https://www.bankofcanada.ca/valet/observations/${series.map((c) => `FX${c}CAD`).join(',')}/json?recent=5`, { signal: AbortSignal.timeout(8000), cache: 'no-store' });
  if (!r.ok) throw new Error(`rates ${r.status}`);
  return ratesFromValet(await r.json(), base, currencies);
}
