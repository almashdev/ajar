// How Ajar renders the @almash/ledger templates (@almash/kit/ledger). One place, used by the migration writer and by the
// test that keeps the migration equal to the package.
export const LEDGER_PARAMS = {
  TZ: 'America/Toronto', STAFF_TABLE: 'app.staff', PARTY_TABLE: 'app.account', PAYABLE_CODE: '2000', PAYABLE_NAME: 'Lister payouts payable',
  CURRENCY_SQL: 'app.base_currency()',
  TO_BASE_SQL: 'case when upper(p_currency) = upper(app.base_currency()) then p_cents else app.to_base(p_cents, upper(p_currency), p_day) end',
  ACCOUNTING_URL: '/staff/accounting',
};
export const BEGIN = '-- >>> @almash/ledger (rendered, do not edit by hand)';
export const END = '-- <<< @almash/ledger';
export async function ledgerSql() {
  const { render, LEDGER_VERSION } = await import('../node_modules/@almash/kit/bin/ledger-render.mjs');
  const opt = { only: ['functions'], replace: true };
  return { version: LEDGER_VERSION, sql: `${render('core', LEDGER_PARAMS, opt)}\n${render('kit-payments', LEDGER_PARAMS, opt)}` };
}
