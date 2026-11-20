-- The ledger becomes a package (owner rule 2026-11-15: Ajar builds the in-house ledger first, the other businesses port
-- it). packages/ledger now holds the brand-neutral core (chart, journal, period lock, posting, reports) and the posting
-- for the kit's payment tables; this migration moves Ajar's installed ledger onto the package's version 1.0.0 in place
-- (same tables, same entries, same reports) and keeps what is Ajar's own in three hooks: ledger_parts (what a payment
-- pays for, unchanged), ledger_extra_due and ledger_extra_post (wallet credit, lister fees on cash rentals, tips).
-- A journal kind is now any short lower-case word, so a business adds its own kinds without touching the core.
-- New build: no source row covers it, see docs/changes.

alter table app.journal drop constraint journal_kind_check;
alter table app.journal add constraint journal_kind_check check (kind ~ '^[a-z][a-z_]{1,29}$');

-- Ajar's own events for the sweep. Orders sit around the package's (payments 10, refunds 20, payouts 60 and 70,
-- chargebacks 80 and 90): wallet 30, lister fees owed 40 and settled 50, tips 100.
create function app.ledger_extra_due(p_limit integer) returns table (k text, o integer, i text) language sql stable security definer set search_path = app, pg_temp as $$
  select * from (
    select 'wallet:' || w.id, 30, w.id::text from app.wallet_entry w where not exists (select 1 from app.journal j where j.source_key = 'wallet:' || w.id)
    union all select 'fee:' || f.id, 40, f.id::text from app.lister_fee_due f where not exists (select 1 from app.journal j where j.source_key = 'fee:' || f.id)
    union all select 'fee_settled:' || f.id, 50, f.id::text from app.lister_fee_due f where f.settled_at is not null and not exists (select 1 from app.journal j where j.source_key = 'fee_settled:' || f.id)
    union all select 'tip:' || q.id, 100, q.id::text from app.rent_request q where q.tip_cents > 0 and q.status = 'closed' and q.paid_at is not null and not exists (select 1 from app.journal j where j.source_key = 'tip:' || q.id)
      and exists (select 1 from app.journal j where j.source_key = 'pay:' || q.payment_id)
    union all select 'tip:' || t.id, 100, t.id::text from app.tip t where t.status = 'paid' and not exists (select 1 from app.journal j where j.source_key = 'tip:' || t.id)
      and exists (select 1 from app.journal j where j.source_key = 'pay:' || t.payment_id)) x (k, o, i)
  order by 2, 1 limit p_limit $$;

create function app.ledger_extra_post(p_key text, p_o integer, p_i text) returns void language plpgsql security definer set search_path = app, pg_temp as $$
begin
  case p_o
    when 30 then perform app.ledger_wallet(w) from app.wallet_entry w where w.id = p_i::uuid;
    when 40 then perform app.ledger_post(p_key, 'fee', (f.created_at at time zone 'America/Toronto')::date, q.number, 'Platform fees owed by the lister on cash rental ' || q.number,
        jsonb_build_array(jsonb_build_object('a', '1150', 'party', f.lister_id, 'cents', app.ledger_base(f.amount_cents, q.currency, (f.created_at at time zone 'America/Toronto')::date)))
        || app.ledger_alloc(app.ledger_base(f.amount_cents, q.currency, (f.created_at at time zone 'America/Toronto')::date), (select jsonb_agg(e) from jsonb_array_elements(app.ledger_rental_parts(q)) e where e ->> 'a' <> '2000'), -1))
      from app.lister_fee_due f join app.rent_request q on q.id = f.rent_request_id where f.id::text = p_i;
    when 50 then perform app.ledger_post(p_key, 'fee_settled', (f.settled_at at time zone 'America/Toronto')::date, q.number, 'Lister fees on ' || q.number || ' taken from a payout',
        jsonb_build_array(jsonb_build_object('a', '2000', 'party', f.lister_id, 'cents', app.ledger_base(f.amount_cents, q.currency, (f.settled_at at time zone 'America/Toronto')::date)),
          jsonb_build_object('a', '1150', 'party', f.lister_id, 'cents', -app.ledger_base(f.amount_cents, q.currency, (f.settled_at at time zone 'America/Toronto')::date))))
      from app.lister_fee_due f join app.rent_request q on q.id = f.rent_request_id where f.id::text = p_i;
    when 100 then perform app.ledger_post(p_key, 'tip', (coalesce(x.at, now()) at time zone 'America/Toronto')::date, x.ref, 'Tip for the lister on ' || x.ref,
        jsonb_build_array(jsonb_build_object('a', '2200', 'party', x.lister, 'cents', app.ledger_base(x.cents, x.cur, (coalesce(x.at, now()) at time zone 'America/Toronto')::date)),
          jsonb_build_object('a', '2000', 'party', x.lister, 'cents', -app.ledger_base(x.cents, x.cur, (coalesce(x.at, now()) at time zone 'America/Toronto')::date))))
      from (select q.closed_at as at, q.number as ref, q.lister_id as lister, q.tip_cents::bigint as cents, q.currency as cur from app.rent_request q where 'tip:' || q.id = p_key
            union all select t.paid_at, t.number, t.lister_id, t.cents::bigint, t.currency from app.tip t where 'tip:' || t.id = p_key) x;
    else raise exception 'No posting rule for %.', p_key using errcode = 'P0001';
  end case;
end $$;
-- >>> @almash/ledger (rendered, do not edit by hand)
-- @almash/ledger core, version 1.0.0. An in-house double-entry ledger for one business database: a chart of
-- accounts, journal entries that always balance (a deferred constraint checks every entry at commit), entries that are
-- never changed (a mistake is reversed), month close and lock, idempotent posting by source key, manual entries with an
-- audit trail, and the reports an accountant needs (general ledger, profit and loss, balance sheet, trial balance,
-- GST/HST return by CRA line, what is owed per party). Money is integer cents in one base currency.
-- Rendered by packages/ledger/bin/render.mjs; the host contract (what the database must already have) is in the README.

-- @section functions
-- post one entry. p_lines: [{a, cents (+ debit, - credit), party}] in the base currency; lines on the same account and
-- party are added up, zero lines dropped. A key seen before posts nothing (null back), so every event posts once.
create or replace function app.ledger_post(p_key text, p_kind text, p_on date, p_ref text, p_memo text, p_lines jsonb, p_staff uuid default null) returns bigint
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id bigint;
begin
  if exists (select 1 from app.journal where source_key = p_key) then return null; end if;
  insert into app.journal (source_key, kind, posted_on, event_on, ref, memo, created_by) values (p_key, p_kind, p_on, p_on, left(p_ref, 80), left(p_memo, 300), p_staff) returning id into v_id;
  insert into app.journal_line (journal_id, account_code, debit_cents, credit_cents, party_id)
    select v_id, a, greatest(s, 0), greatest(-s, 0), party from (
      select x ->> 'a' a, nullif(x ->> 'party', '')::uuid party, sum((x ->> 'cents')::bigint) s from jsonb_array_elements(p_lines) x group by 1, 2) g where s <> 0;
  -- checked now, so a caller that catches the error keeps the rest of its work
  set constraints app.journal_balanced, app.journal_line_balanced immediate;
  set constraints app.journal_balanced, app.journal_line_balanced deferred;
  return v_id;
end $$;

-- spread an amount over weighted parts [{a, cents, party}] (signs kept, so a negative part such as a discount the
-- business pays offsets the others), the odd cents on the largest part
create or replace function app.ledger_alloc(p_amount bigint, p_parts jsonb, p_sign integer default 1) returns jsonb language plpgsql immutable as $$
declare v_w numeric; v_out jsonb := '[]'; v_done bigint := 0; v_big integer; x jsonb; i integer := 0; v_c bigint;
begin
  select sum((e ->> 'cents')::bigint) into v_w from jsonb_array_elements(p_parts) e;
  if coalesce(v_w, 0) = 0 or p_amount = 0 then return '[]'; end if;
  select o - 1 into v_big from jsonb_array_elements(p_parts) with ordinality t(e, o) order by abs((e ->> 'cents')::bigint) desc, o limit 1;
  for x in select e from jsonb_array_elements(p_parts) e loop
    v_c := trunc(p_amount * (x ->> 'cents')::bigint / v_w);
    v_out := v_out || jsonb_build_array(jsonb_build_object('a', x ->> 'a', 'party', x ->> 'party', 'cents', p_sign * v_c));
    v_done := v_done + v_c; i := i + 1;
  end loop;
  return jsonb_set(v_out, array[v_big::text, 'cents'], to_jsonb(p_sign * (((v_out -> v_big ->> 'cents')::bigint * p_sign) + p_amount - v_done)));
end $$;

-- the currency the books are kept in, and an amount in another currency turned into it on a day
create or replace function app.ledger_currency() returns text language sql stable security definer set search_path = app, pg_temp as $$ select app.base_currency() $$;
create or replace function app.ledger_base(p_cents bigint, p_currency text, p_day date) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select case when upper(p_currency) = upper(app.base_currency()) then p_cents else app.to_base(p_cents, upper(p_currency), p_day) end $$;

-- ------------------------------------------------------------------ reports (one read for the page, the export and the statement)
create or replace function app.ledger_report(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_view text := coalesce(nullif(p ->> 'view', ''), 'tb'); v_today date := (now() at time zone 'America/Toronto')::date;
  v_from date := coalesce(nullif(p ->> 'from', '')::date, date_trunc('month', v_today)::date); v_to date := coalesce(nullif(p ->> 'to', '')::date, v_today); v jsonb;
  v_103 bigint; v_104 bigint; v_101 bigint; v_106 bigint;
begin
  if v_to < v_from then raise exception 'The end date is before the start date.' using errcode = 'P0001'; end if;
  v := jsonb_build_object('view', v_view, 'from', v_from, 'to', v_to, 'currency', app.ledger_currency(),
    'periods', (select coalesce(jsonb_agg(jsonb_build_object('month', month, 'closed_at', closed_at, 'by', (select name from app.staff where id = closed_by)) order by month desc), '[]') from app.ledger_period where closed_at is not null));
  if v_view = 'tb' then
    return v || jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'type', a.type, 'debit_cents', coalesce(t.d, 0), 'credit_cents', coalesce(t.c, 0)) order by a.code), '[]')
      from app.ledger_account a left join (select l.account_code, sum(l.debit_cents) d, sum(l.credit_cents) c from app.journal_line l join app.journal j on j.id = l.journal_id where j.posted_on <= v_to group by 1) t on t.account_code = a.code
      where coalesce(t.d, 0) + coalesce(t.c, 0) > 0 or a.active));
  elsif v_view = 'pl' then
    select v || jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'type', type, 'cents', cents) order by code), '[]'),
        'revenue_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0), 'expense_cents', coalesce(sum(cents) filter (where type = 'expense'), 0),
        'net_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0)) into v
      from (select a.code, a.name, a.type, coalesce(sum(case when a.type = 'revenue' then l.credit_cents - l.debit_cents else l.debit_cents - l.credit_cents end), 0)::bigint cents
        from app.ledger_account a left join app.journal_line l on l.account_code = a.code and exists (select 1 from app.journal j where j.id = l.journal_id and j.posted_on between v_from and v_to)
        where a.type in ('revenue', 'expense') group by a.code, a.name, a.type) s;
    return v;
  elsif v_view = 'bs' then
    return v || (select jsonb_build_object('rows', coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name, 'type', type, 'cents', cents) order by code) filter (where type in ('asset', 'liability', 'equity')), '[]'),
        'assets_cents', coalesce(sum(cents) filter (where type = 'asset'), 0), 'liabilities_cents', coalesce(sum(cents) filter (where type = 'liability'), 0),
        'earnings_cents', coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0),
        'equity_cents', coalesce(sum(cents) filter (where type = 'equity'), 0) + coalesce(sum(cents) filter (where type = 'revenue'), 0) - coalesce(sum(cents) filter (where type = 'expense'), 0))
      from (select a.code, a.name, a.type, coalesce(sum(case when a.type in ('asset', 'expense') then l.debit_cents - l.credit_cents else l.credit_cents - l.debit_cents end), 0)::bigint cents
        from app.ledger_account a left join app.journal_line l on l.account_code = a.code and exists (select 1 from app.journal j where j.id = l.journal_id and j.posted_on <= v_to) group by a.code, a.name, a.type) s);
  elsif v_view = 'gl' then
    return v || jsonb_build_object('account', nullif(p ->> 'account', ''), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'posted_on', j.posted_on, 'kind', j.kind, 'ref', j.ref, 'memo', j.memo, 'code', l.account_code,
        'name', a.name, 'debit_cents', l.debit_cents, 'credit_cents', l.credit_cents, 'party', (select name from app.account where id = l.party_id)) order by j.posted_on, j.id, l.id), '[]')
      from (select * from app.journal j where j.posted_on between v_from and v_to order by j.posted_on desc, j.id desc limit 2000) j join app.journal_line l on l.journal_id = j.id join app.ledger_account a on a.code = l.account_code
      where coalesce(p ->> 'account', '') = '' or l.account_code = p ->> 'account'));
  elsif v_view = 'tax' then
    -- the GST/HST return (GST34) for the period: 101 revenue, 103 tax collected, 104 adjustments (tax refunded), 106 ITCs, 109 net tax
    select coalesce(sum(l.credit_cents - l.debit_cents), 0) into v_101 from app.journal_line l join app.journal j on j.id = l.journal_id join app.ledger_account a on a.code = l.account_code where a.cra_line = '101' and j.posted_on between v_from and v_to;
    select coalesce(sum(l.credit_cents), 0), -coalesce(sum(l.debit_cents), 0) into v_103, v_104 from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = '2100' and j.kind not in ('manual', 'reversal') and j.posted_on between v_from and v_to;
    select coalesce(sum(l.debit_cents - l.credit_cents), 0) into v_106 from app.journal_line l join app.journal j on j.id = l.journal_id where l.account_code = '1300' and j.posted_on between v_from and v_to;
    return v || jsonb_build_object('lines', jsonb_build_array(
      jsonb_build_object('line', '101', 'label', 'Sales and other revenue', 'cents', v_101), jsonb_build_object('line', '103', 'label', 'GST/HST collected or collectible', 'cents', v_103),
      jsonb_build_object('line', '104', 'label', 'Adjustments (tax given back on refunds)', 'cents', v_104), jsonb_build_object('line', '105', 'label', 'Total GST/HST and adjustments', 'cents', v_103 + v_104),
      jsonb_build_object('line', '106', 'label', 'Input tax credits (ITCs)', 'cents', v_106), jsonb_build_object('line', '108', 'label', 'Total ITCs and adjustments', 'cents', v_106),
      jsonb_build_object('line', '109', 'label', 'Net tax', 'cents', v_103 + v_104 - v_106)));
  elsif v_view = 'payouts' then
    return v || jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('party_id', party_id, 'name', coalesce(a.name, 'Closed account'), 'email', a.email, 'cents', owed) order by owed desc), '[]')
      from (select party_id, sum(credit_cents - debit_cents) owed from app.journal_line where account_code = '2000' and party_id is not null group by 1 having sum(credit_cents - debit_cents) <> 0) o left join app.account a on a.id = o.party_id),
      'total_cents', (select coalesce(sum(credit_cents - debit_cents), 0) from app.journal_line where account_code = '2000'));
  elsif v_view = 'journal' then
    return v || jsonb_build_object('accounts', (select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by code) from app.ledger_account where active),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', j.id, 'posted_on', j.posted_on, 'kind', j.kind, 'ref', j.ref, 'memo', j.memo, 'by', (select name from app.staff where id = j.created_by),
        'reversed', exists (select 1 from app.journal r where r.source_key = 'reverse:' || j.id),
        'lines', (select jsonb_agg(jsonb_build_object('code', l.account_code, 'debit_cents', l.debit_cents, 'credit_cents', l.credit_cents) order by l.id) from app.journal_line l where l.journal_id = j.id)) order by j.id desc), '[]')
      from (select * from app.journal where kind in ('manual', 'reversal') and posted_on between v_from and v_to order by id desc limit 300) j),
      'problems', (select count(*) from app.todo where kind = 'ledger_failed' and done_at is null));
  end if;
  raise exception 'Choose a report.' using errcode = 'P0001';
end $$;

create or replace function app.d_accounting(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  return app.ledger_report(p);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter dates as YYYY-MM-DD.' using errcode = 'P0001';
end $$;

-- a manual entry (up to 8 lines: account_N, debit_N, credit_N) or the reversal of one; both audited
create or replace function app.d_ledger_entry(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_lines jsonb := '[]'; i integer; v_a text; v_d bigint; v_c bigint; v_sd bigint := 0; v_sc bigint := 0; v_id bigint; j app.journal;
  v_on date := coalesce(nullif(p ->> 'posted_on', '')::date, (now() at time zone 'America/Toronto')::date); v_memo text := btrim(left(coalesce(p ->> 'memo', ''), 300));
begin
  perform app.need_role('admin', 'finance');
  if p ->> 'action' = 'reverse' then
    select * into j from app.journal where id = (p ->> 'id')::bigint and kind = 'manual';
    if j.id is null then raise exception 'Only a manual entry can be reversed here.' using errcode = 'P0001'; end if;
    v_id := app.ledger_post('reverse:' || j.id, 'reversal', v_on, j.ref, 'Reverses entry ' || j.id || ': ' || j.memo,
      (select jsonb_agg(jsonb_build_object('a', l.account_code, 'party', l.party_id, 'cents', l.credit_cents - l.debit_cents)) from app.journal_line l where l.journal_id = j.id), app.me());
    if v_id is null then raise exception 'This entry was already reversed.' using errcode = 'P0001'; end if;
  else
    if length(v_memo) < 2 then raise exception 'Say what the entry is for.' using errcode = 'P0001'; end if;
    for i in 1..8 loop
      v_a := nullif(btrim(p ->> ('account_' || i)), '');
      v_d := coalesce(round(nullif(btrim(p ->> ('debit_' || i)), '')::numeric * 100), 0); v_c := coalesce(round(nullif(btrim(p ->> ('credit_' || i)), '')::numeric * 100), 0);
      continue when v_a is null and v_d = 0 and v_c = 0;
      if v_a is null or not exists (select 1 from app.ledger_account where code = v_a and active) then raise exception 'Line %: choose an account.', i using errcode = 'P0001'; end if;
      if v_d < 0 or v_c < 0 or (v_d > 0) = (v_c > 0) then raise exception 'Line %: enter a debit or a credit, not both.', i using errcode = 'P0001'; end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('a', v_a, 'cents', v_d - v_c)); v_sd := v_sd + v_d; v_sc := v_sc + v_c;
    end loop;
    if jsonb_array_length(v_lines) < 2 then raise exception 'An entry needs at least two lines.' using errcode = 'P0001'; end if;
    if v_sd <> v_sc then raise exception 'Debits ($%) and credits ($%) must be equal.', trim(to_char(v_sd / 100.0, 'FM99999990.00')), trim(to_char(v_sc / 100.0, 'FM99999990.00')) using errcode = 'P0001'; end if;
    v_id := app.ledger_post('manual:' || gen_random_uuid(), 'manual', v_on, nullif(btrim(left(p ->> 'ref', 80)), ''), v_memo, v_lines, app.me());
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'ledger.' || coalesce(p ->> 'action', 'entry'), v_id::text, jsonb_build_object('memo', coalesce(nullif(v_memo, ''), j.memo), 'on', v_on, 'lines', v_lines));
  return jsonb_build_object('ok', true, 'id', v_id);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'Enter amounts like 12.50 and dates as YYYY-MM-DD.' using errcode = 'P0001';
end $$;

-- close a month (Finance or Admin, a month that has ended) or reopen it (Admin only)
create or replace function app.d_ledger_period(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_m date := date_trunc('month', nullif(p ->> 'month', '')::date)::date;
begin
  perform app.need_role('admin', 'finance');
  if v_m is null then raise exception 'Choose a month.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'reopen' then
    perform app.need_role('admin');
    update app.ledger_period set closed_at = null, closed_by = null where month = v_m and closed_at is not null;
    if not found then raise exception 'That month is open.' using errcode = 'P0001'; end if;
  else
    if v_m >= date_trunc('month', now() at time zone 'America/Toronto')::date then raise exception 'Only a month that has ended can be closed.' using errcode = 'P0001'; end if;
    if exists (select 1 from app.todo where kind = 'ledger_failed' and done_at is null) then raise exception 'Some money events could not be posted yet. Fix them first (see the to do list).' using errcode = 'P0001'; end if;
    insert into app.ledger_period (month, closed_at, closed_by) values (v_m, now(), app.me()) on conflict (month) do update set closed_at = now(), closed_by = app.me() where app.ledger_period.closed_at is null;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'ledger.' || coalesce(p ->> 'action', 'close'), v_m::text, '{}'::jsonb);
  return jsonb_build_object('ok', true);
exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Choose a month.' using errcode = 'P0001';
end $$;


-- @almash/ledger posting for the kit's payment tables (app.payment, app.payout, app.payment_dispute), version 1.0.0.
-- After core.sql.tmpl and a chart of accounts with 1000 (processor balance), 1010 (bank), 1200 (funds held in
-- disputes), 2400 (unallocated payments), 5000 (processing fees), 5010 (chargebacks lost), the payable account and the
-- 40xx revenue accounts (a refund books fees given back to 4900).

-- @section functions
-- ------------------------------------------------------------------ posting each kind of event
create or replace function app.ledger_payment(x app.payment) returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v_day date := (coalesce(x.updated_at, x.created_at) at time zone 'America/Toronto')::date; v_amt bigint; v_parts jsonb; v_cash text := case when x.kind = 'manual' then '1010' else '1000' end; v_fee bigint := 0; v_lines jsonb;
begin
  v_amt := app.ledger_base(x.captured_cents, x.currency, v_day);
  v_parts := app.ledger_parts(x.reference, x.kind);
  if v_parts is null then v_parts := jsonb_build_array(jsonb_build_object('a', '2400', 'cents', 1)); end if;
  if v_cash = '1000' then v_fee := least(round(v_amt * coalesce(app.setting_int('ledger_card_fee_bps'), 0) / 10000.0) + coalesce(app.setting_int('ledger_card_fee_cents'), 0), v_amt); end if;
  v_lines := jsonb_build_array(jsonb_build_object('a', v_cash, 'cents', v_amt), jsonb_build_object('a', '5000', 'cents', v_fee), jsonb_build_object('a', '1000', 'cents', -v_fee)) || app.ledger_alloc(v_amt, v_parts, -1);
  return app.ledger_post('pay:' || x.id, 'payment', v_day, x.reference, case x.kind when 'hold' then 'Deposit hold collected for ' when 'manual' then 'Payment recorded by hand for ' else 'Card payment for ' end || x.reference, v_lines);
end $$;

-- a refund gives back, in proportion, what the payment paid for; the business's fees given back show as refunded fees
create or replace function app.ledger_refund(x app.payment) returns bigint language plpgsql security definer set search_path = app, pg_temp as $$
declare v_day date := (coalesce(x.updated_at, x.created_at) at time zone 'America/Toronto')::date; v_amt bigint; v_parts jsonb; v_cash text;
begin
  select coalesce(jsonb_agg(jsonb_build_object('a', case when l.account_code like '40%' then '4900' else l.account_code end, 'party', l.party_id, 'cents', l.credit_cents)), '[]'), max(case when l.debit_cents > 0 and l.account_code in ('1000', '1010') then l.account_code end)
    into v_parts, v_cash from app.journal j join app.journal_line l on l.journal_id = j.id
   where j.source_key = 'pay:' || x.parent_id and l.credit_cents > 0 and not (l.account_code = '1000');
  if jsonb_array_length(v_parts) = 0 then return null; end if;  -- its payment is posted first
  v_amt := app.ledger_base(x.amount_cents, x.currency, v_day);
  return app.ledger_post('refund:' || x.id, 'refund', v_day, x.reference, 'Refund on ' || x.reference, app.ledger_alloc(v_amt, v_parts) || jsonb_build_array(jsonb_build_object('a', coalesce(v_cash, '1000'), 'cents', -v_amt)));
end $$;

-- ------------------------------------------------------------------ the sweep: posts what is new, idempotently
-- One pass over every money event that has no entry yet, oldest kind first. The processor's own events (payments,
-- refunds, payouts, chargebacks) are posted here; the business adds its own events through the two hooks
-- ledger_extra_due (what is waiting: key, order, id) and ledger_extra_post (post one). Orders: payments 10, refunds 20,
-- payouts 60, payouts that came back 70, chargebacks 80 and 90; a business picks its own numbers around them. An event
-- that cannot post becomes one to do for Finance and never stops the others.
create or replace function app.api_ledger_sweep(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_n integer := 0; v_err integer := 0; v_lim integer := greatest(least(coalesce((p ->> 'limit')::integer, 500), 5000), 1); v_notices jsonb := '[]'; v_key text;
  v_month date := (date_trunc('month', now() at time zone 'America/Toronto') - interval '1 month')::date; v_s jsonb;
begin
  if not app.setting_bool('ledger_on') then return jsonb_build_object('posted', 0, 'failed', 0, 'notices', v_notices); end if;
  for r in
    select c.k, c.o, c.i from (
      select 'pay:' || x.id k, 10 o, x.id::text i from app.payment x where x.kind in ('charge', 'manual', 'hold') and x.status = 'succeeded' and x.captured_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'pay:' || x.id)
      union all select 'refund:' || x.id, 20, x.id::text from app.payment x where x.kind = 'refund' and x.status = 'succeeded' and not exists (select 1 from app.journal j where j.source_key = 'refund:' || x.id)
      union all select 'payout:' || o.id, 60, o.id::text from app.payout o where o.status in ('sent', 'reversed') and not exists (select 1 from app.journal j where j.source_key = 'payout:' || o.id)
      union all select 'payout_rev:' || o.id, 70, o.id::text from app.payout o where o.reversed_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'payout_rev:' || o.id)
      union all select 'dispute:' || d.dispute_id || ':open', 80, d.dispute_id from app.payment_dispute d where d.amount_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':open')
      union all select 'dispute:' || d.dispute_id || ':' || d.status, 90, d.dispute_id from app.payment_dispute d where d.status in ('won', 'lost') and d.amount_cents > 0 and not exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':' || d.status)
      union all select e.k, e.o, e.i from app.ledger_extra_due(v_lim) e) c
    order by c.o, c.k limit v_lim
  loop
    begin
      v_key := r.k;
      case r.o
        when 10 then perform app.ledger_payment(x) from app.payment x where x.id = r.i::uuid;
        when 20 then perform app.ledger_refund(x) from app.payment x where x.id = r.i::uuid;
        when 60 then perform app.ledger_post(r.k, 'payout', (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date, o.reference, 'Payout for ' || o.reference,
            jsonb_build_array(jsonb_build_object('a', '2000', 'party', o.party_id, 'cents', app.ledger_base(o.amount_cents, o.currency, (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1000', 'cents', -app.ledger_base(o.amount_cents, o.currency, (coalesce(o.sent_at, o.updated_at) at time zone 'America/Toronto')::date))))
          from app.payout o where o.id = r.i::uuid;
        when 70 then perform app.ledger_post(r.k, 'payout_reversal', (o.updated_at at time zone 'America/Toronto')::date, o.reference, 'Payout for ' || o.reference || ' came back',
            jsonb_build_array(jsonb_build_object('a', '1000', 'cents', app.ledger_base(o.reversed_cents, o.currency, (o.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '2000', 'party', o.party_id, 'cents', -app.ledger_base(o.reversed_cents, o.currency, (o.updated_at at time zone 'America/Toronto')::date))))
          from app.payout o where o.id = r.i::uuid;
        when 80 then perform app.ledger_post(r.k, 'dispute', (d.updated_at at time zone 'America/Toronto')::date, x.reference, 'Chargeback opened on ' || coalesce(x.reference, d.dispute_id),
            jsonb_build_array(jsonb_build_object('a', '1200', 'cents', app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1000', 'cents', -app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date))))
          from app.payment_dispute d left join app.payment x on x.id = d.payment_id where d.dispute_id = r.i;
        when 90 then perform app.ledger_post(r.k, 'dispute', (d.updated_at at time zone 'America/Toronto')::date, x.reference, 'Chargeback ' || d.status || ' on ' || coalesce(x.reference, d.dispute_id),
            jsonb_build_array(jsonb_build_object('a', case when d.status = 'won' then '1000' else '5010' end, 'cents', app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date)),
              jsonb_build_object('a', '1200', 'cents', -app.ledger_base(d.amount_cents, coalesce(x.currency, 'cad'), (d.updated_at at time zone 'America/Toronto')::date))))
          from app.payment_dispute d left join app.payment x on x.id = d.payment_id where d.dispute_id = r.i and exists (select 1 from app.journal j where j.source_key = 'dispute:' || d.dispute_id || ':open');
        else perform app.ledger_extra_post(r.k, r.o, r.i);
      end case;
      if exists (select 1 from app.journal where source_key = v_key) then v_n := v_n + 1; end if;
    exception when others then
      v_err := v_err + 1;
      insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('The ledger could not post ' || v_key || ': check it on the Accounting page', 2, 'system', 'ledger_failed', 'finance', '/staff/accounting', 'ledger:' || v_key, left(sqlerrm, 300))
        on conflict (subject) where done_at is null do nothing;
    end;
  end loop;
  -- the monthly statement for Finance, once, for last month (from the first month with entries)
  if app.setting_bool('ledger_statement_on') and exists (select 1 from app.journal where posted_on < v_month + interval '1 month')
     and not exists (select 1 from app.ledger_period where month = v_month and statement_at is not null) then
    insert into app.ledger_period (month, statement_at) values (v_month, now()) on conflict (month) do update set statement_at = now();
    v_s := app.ledger_report(jsonb_build_object('view', 'pl', 'from', v_month, 'to', (v_month + interval '1 month' - interval '1 day')::date));
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'staff_ledger_statement', 'to', coalesce(nullif(app.staff_emails('finance'), '[]'::jsonb), app.staff_emails('admin')),
      'data', jsonb_build_object('month', to_char(v_month, 'FMMonth YYYY'), 'from', v_month, 'revenue_cents', v_s -> 'revenue_cents', 'expense_cents', v_s -> 'expense_cents', 'net_cents', v_s -> 'net_cents',
        'tax', app.ledger_report(jsonb_build_object('view', 'tax', 'from', v_month, 'to', (v_month + interval '1 month' - interval '1 day')::date)) -> 'lines',
        'owed_cents', (select coalesce(sum(credit_cents - debit_cents), 0) from app.journal_line where account_code = '2000'), 'currency', app.ledger_currency())));
  end if;
  return jsonb_build_object('posted', v_n, 'failed', v_err, 'notices', v_notices);
end $$;
-- <<< @almash/ledger

select app.posture(array[]::text[]);
update app.schema_marker set version = 72, applied_at = now();
