// Exchange rates (YP-35). Pure helpers shared by the rates job and the pages. A rate is units of a currency for one
// unit of the base currency.
export type Rates = Record<string, number>;

/** The Bank of Canada valet answer (Canadian dollars per unit of each currency, series FX<CUR>CAD) to rates against
 *  the base. The newest observation that has a value is used for each currency. */
export function ratesFromValet(json: unknown, base: string, currencies: readonly string[]): Rates {
  const obs = (json as { observations?: Array<Record<string, unknown>> } | null)?.observations ?? [];
  const cadPer = (cur: string): number | null => {
    if (cur === 'CAD') return 1;
    for (let i = obs.length - 1; i >= 0; i--) {
      const v = Number((obs[i]?.[`FX${cur}CAD`] as { v?: unknown } | undefined)?.v);
      if (Number.isFinite(v) && v > 0) return v;
    }
    return null;
  };
  const b = cadPer(base);
  const out: Rates = {};
  if (!b) return out;
  for (const c of currencies) { const x = cadPer(c); if (x && c !== base) out[c] = Number((b / x).toFixed(8)); }
  return out;
}

/** An amount in one currency shown in another, through the base. Null when a rate is missing. */
export function convertCents(cents: number, from: string, to: string, base: string, rates: Rates): number | null {
  if (from === to) return cents;
  const f = from === base ? 1 : rates[from], t = to === base ? 1 : rates[to];
  if (!f || !t) return null;
  return Math.round((cents / f) * t);
}
