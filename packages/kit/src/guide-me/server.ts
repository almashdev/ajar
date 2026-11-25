// Guide me, the server's side: the body a GuideMe component POSTs, checked, as the `p` of app.guide_me_do (sql/guide-me.sql.tmpl).
//   GET  {endpoint}                                   app.guide_me_state(kind, id): { on, run }
//   POST {endpoint} {op: 'pref', on}                  keep Guide me on (or off)
//   POST {endpoint} {op: 'start', flow, portal, total, step}            a run begins: { id }
//   POST {endpoint} {op: 'step' | 'end', run, index, step, skipped, status}   where it stands, how it ended
// The route answers 401 when nobody is signed in (the component then keeps nothing on the server), and passes the
// signed-in person's kind ('staff', 'customer', ...) and id, never ones from the browser.
const id = (v: unknown, n = 60) => (typeof v === 'string' && /^[a-z0-9-]+$/.test(v) ? v.slice(0, n) : null);

export function guideMeBody(b: unknown): Record<string, unknown> | null {
  const o = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>;
  const op = typeof o.op === 'string' && ['pref', 'start', 'step', 'end'].includes(o.op) ? o.op : null;
  if (!op) return null;
  const run = typeof o.run === 'string' && /^[0-9a-f-]{36}$/i.test(o.run) ? o.run : null;
  return { op, on: o.on === true, flow: id(o.flow), portal: id(o.portal, 20), total: Number.isInteger(o.total) ? o.total : null, run,
    index: Number.isInteger(o.index) ? o.index : null, step: id(o.step), status: o.status === 'completed' || o.status === 'exited' ? o.status : null,
    skipped: Array.isArray(o.skipped) ? o.skipped.map((x) => id(x)).filter((x): x is string => !!x).slice(0, 60) : [] };
}
