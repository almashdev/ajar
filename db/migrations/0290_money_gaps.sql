-- 0290 The rest of the money ledger lines (almash REQ-150): Finance records cash, a cheque, a bank transfer or an e-Transfer and splits one payment
-- over several records; a reported e-Transfer that is not found is chased; an invoice to any person or company with a pay link; monthly statements
-- for listers, drafted and approved by a person; expenses with a receipt, who paid, what is paid back, and subscriptions.
-- Nothing is emailed by itself: the two automatic parts that are new (etransfer_chase_on, statements_on) ship off.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzz_money_gaps.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('etransfer_chase_days', '2', 'e-Transfers: days after a customer said they sent one before it counts as not found', 'payments', false),
  ('etransfer_chase_on', 'false', 'e-Transfers: email the customer once when a reported e-Transfer is not found', 'payments', false),
  ('invoice_tax_bps', '1300', 'Invoices: GST/HST on a new invoice, in hundredths of a percent', 'payments', false),
  ('invoice_due_days', '14', 'Invoices: days to pay a new invoice', 'payments', false),
  ('gst_number', '""', 'Our GST/HST number, shown on invoices. Empty: no number is shown', 'payments', false),
  ('statements_on', 'false', 'Lister statements: draft last month by itself. A person still approves and sends each one', 'payouts', false),
  ('statements_day', '3', 'Lister statements: the day of the month they are drafted', 'payouts', false),
  ('expense_remind_on', 'true', 'Expenses: a monthly to do for Finance about receipts, subscriptions and money to pay back', 'payments', false);

-- ================================================================== an invoice to any person or company
create sequence app.invoice_number start 1001;
create table app.invoice (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique default 'AJV-' || nextval('app.invoice_number'),
  view_key        uuid not null unique default gen_random_uuid(), -- the page the customer opens: nobody can guess it
  status          text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'void')),
  to_name         text not null check (length(to_name) between 2 and 120),
  to_company      text check (length(to_company) <= 120),
  to_email        text not null check (to_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(to_email) <= 200),
  to_address      text check (length(to_address) <= 300),
  lines           jsonb not null check (jsonb_array_length(lines) between 1 and 8), -- [{text, qty, unit_cents, cents}]
  subtotal_cents  bigint not null check (subtotal_cents > 0),
  tax_bps         integer not null check (tax_bps between 0 and 3000),
  tax_cents       bigint not null check (tax_cents >= 0),
  total_cents     bigint not null check (total_cents between 1 and 10000000 and total_cents = subtotal_cents + tax_cents),
  due_on          date not null,
  note            text check (length(note) <= 500),
  void_why        text check (length(void_why) <= 300),
  created_by      uuid references app.staff (id) on delete set null,
  sent_by         uuid references app.staff (id) on delete set null,
  sent_at         timestamptz,
  reminded_at     timestamptz,
  overdue_told_at timestamptz,
  paid_at         timestamptz,
  payment_id      uuid references app.payment (id) on delete set null,
  created_at      timestamptz not null default now(),
  check ((status = 'paid') = (paid_at is not null))
);
create index invoice_open on app.invoice (due_on) where status = 'sent';
create index invoice_created_by on app.invoice (created_by);
create index invoice_sent_by on app.invoice (sent_by);
create index invoice_payment on app.invoice (payment_id);
alter table app.invoice enable row level security;
revoke all on app.invoice from public, anon, authenticated, service_role;
revoke all on sequence app.invoice_number from public, anon, authenticated, service_role;
insert into app.ledger_account (code, name, type, cra_line, note) values ('4040', 'Invoiced services', 'revenue', '101', 'Invoices Finance writes to a person or a company');

create function app.invoice_json(i app.invoice) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', i.number, 'status', i.status, 'to_name', i.to_name, 'to_company', i.to_company, 'to_address', i.to_address, 'lines', i.lines, 'subtotal_cents', i.subtotal_cents, 'tax_bps', i.tax_bps, 'tax_cents', i.tax_cents,
    'total_cents', i.total_cents, 'due_on', i.due_on, 'note', i.note, 'sent_at', i.sent_at, 'paid_at', i.paid_at, 'how', app.paid_how(i.payment_id), 'gst_number', nullif(app.setting('gst_number') #>> '{}', ''),
    'overdue', i.status = 'sent' and i.due_on < app.toronto_today()) $$;
create function app.d_invoices(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  if p ? 'id' then
    return (select app.invoice_json(i) || jsonb_build_object('id', i.id, 'to_email', i.to_email, 'view_key', i.view_key, 'void_why', i.void_why, 'reminded_at', i.reminded_at, 'by', (select s.name from app.staff s where s.id = i.created_by), 'created_at', i.created_at,
        'reported', app.transfer_reported(array[i.number])) from app.invoice i where i.id = app.uuid_of(p, 'id'));
  end if;
  return jsonb_build_object('tax_bps', coalesce(app.setting_int('invoice_tax_bps'), 0), 'due_on', app.toronto_today() + coalesce(app.setting_int('invoice_due_days'), 14),
    'open_cents', (select coalesce(sum(total_cents), 0) from app.invoice where status = 'sent'), 'late_cents', (select coalesce(sum(total_cents), 0) from app.invoice where status = 'sent' and due_on < app.toronto_today()),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'status', i.status, 'to_name', i.to_name, 'to_company', i.to_company, 'total_cents', i.total_cents, 'due_on', i.due_on, 'sent_at', i.sent_at, 'paid_at', i.paid_at, 'created_at', i.created_at,
        'overdue', i.status = 'sent' and i.due_on < app.toronto_today()) order by i.created_at desc), '[]') from (select * from app.invoice order by created_at desc limit 300) i));
end $$;

-- p.do: save (a draft, new or changed), send, remind, void
create function app.d_invoice_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.invoice; v_do text := coalesce(p ->> 'do', ''); n integer; v_lines jsonb := '[]'; v_text text; v_qty numeric; v_unit integer; v_sub bigint := 0; v_tax bigint; v_bps integer; v_due date; v_id uuid := app.uuid_of(p, 'id');
  v_name text := btrim(left(coalesce(p ->> 'to_name', ''), 120)); v_mail text := lower(btrim(left(coalesce(p ->> 'to_email', ''), 200))); v_note text := nullif(btrim(left(coalesce(p ->> 'note', ''), 500)), ''); v_why text := btrim(left(coalesce(p ->> 'reason', ''), 300));
begin
  perform app.need_role('admin', 'finance');
  if v_do = 'save' then
    if length(v_name) < 2 then raise exception 'Write the name of the person the invoice is for.' using errcode = 'P0001'; end if;
    if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter an email address for the invoice.' using errcode = 'P0001'; end if;
    for n in 1..8 loop
      v_text := btrim(left(coalesce(p ->> ('text_' || n), ''), 200)); v_unit := app.cents_of(p ->> ('price_' || n));
      continue when v_text = '' and v_unit is null;
      if length(v_text) < 2 then raise exception 'Line %: say what it is for.', n using errcode = 'P0001'; end if;
      if coalesce(v_unit, 0) <= 0 then raise exception 'Line %: enter a price.', n using errcode = 'P0001'; end if;
      begin v_qty := coalesce(nullif(btrim(p ->> ('qty_' || n)), ''), '1')::numeric; exception when invalid_text_representation then v_qty := 0; end;
      if v_qty is null or v_qty <= 0 or v_qty > 10000 or v_qty <> round(v_qty, 2) then raise exception 'Line %: enter how many, like 2 or 1.5.', n using errcode = 'P0001'; end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('text', v_text, 'qty', trim_scale(v_qty), 'unit_cents', v_unit, 'cents', round(v_qty * v_unit)::bigint)); v_sub := v_sub + round(v_qty * v_unit)::bigint;
    end loop;
    if v_sub <= 0 then raise exception 'Add at least one line with a price.' using errcode = 'P0001'; end if;
    begin v_bps := round(coalesce(nullif(btrim(p ->> 'tax_percent'), '')::numeric * 100, app.setting_int('invoice_tax_bps'), 0)); exception when invalid_text_representation then v_bps := -1; end;
    if v_bps not between 0 and 3000 then raise exception 'Enter the tax as a percent from 0 to 30.' using errcode = 'P0001'; end if;
    begin v_due := coalesce(nullif(p ->> 'due_on', '')::date, app.toronto_today() + coalesce(app.setting_int('invoice_due_days'), 14)); exception when others then v_due := null; end;
    if v_due is null or v_due < app.toronto_today() or v_due > app.toronto_today() + 366 then raise exception 'Choose a day to pay by, from today to a year from now.' using errcode = 'P0001'; end if;
    v_tax := round(v_sub * v_bps / 10000.0);
    if v_sub + v_tax > 10000000 then raise exception 'One invoice is $100,000 at most.' using errcode = 'P0001'; end if;
    perform app.staff_words_check(concat_ws(' ', v_note, (select string_agg(e ->> 'text', ' ') from jsonb_array_elements(v_lines) e)), array[v_mail]);
    if v_id is null then
      insert into app.invoice (to_name, to_company, to_email, to_address, lines, subtotal_cents, tax_bps, tax_cents, total_cents, due_on, note, created_by)
        values (v_name, nullif(btrim(left(p ->> 'to_company', 120)), ''), v_mail, nullif(btrim(left(p ->> 'to_address', 300)), ''), v_lines, v_sub, v_bps, v_tax, v_sub + v_tax, v_due, v_note, app.me()) returning * into i;
    else
      update app.invoice set to_name = v_name, to_company = nullif(btrim(left(p ->> 'to_company', 120)), ''), to_email = v_mail, to_address = nullif(btrim(left(p ->> 'to_address', 300)), ''), lines = v_lines, subtotal_cents = v_sub, tax_bps = v_bps, tax_cents = v_tax,
        total_cents = v_sub + v_tax, due_on = v_due, note = v_note where id = v_id and status = 'draft' returning * into i;
      if i.id is null then raise exception 'Only a draft is changed. Cancel this one and write a new one.' using errcode = 'P0001'; end if;
    end if;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'invoice.save', i.id::text, jsonb_build_object('number', i.number, 'amount_cents', i.total_cents));
    return jsonb_build_object('ok', true, 'id', i.id, 'number', i.number, 'go', '/staff/invoices/' || i.id);
  end if;
  perform app.payreq_lock(coalesce((select x.number from app.invoice x where x.id = v_id), ''));
  select * into i from app.invoice where id = v_id for update;
  if i.id is null then raise exception 'That invoice was not found.' using errcode = 'P0001'; end if;
  if v_do = 'send' then
    if i.status <> 'draft' then raise exception 'This invoice is not a draft.' using errcode = 'P0001'; end if;
    if i.due_on < app.toronto_today() then raise exception 'Its day to pay is over. Change the draft first.' using errcode = 'P0001'; end if;
    update app.invoice set status = 'sent', sent_at = now(), sent_by = app.me() where id = i.id;
  elsif v_do = 'remind' then
    if i.status <> 'sent' then raise exception 'Nothing is open on this invoice.' using errcode = 'P0001'; end if;
    if greatest(i.sent_at, i.reminded_at) > now() - interval '20 hours' then raise exception 'They were emailed less than a day ago.' using errcode = 'P0001'; end if;
    if app.transfer_reported(array[i.number]) or app.bank_may_be_for(i.number) then raise exception 'An e-Transfer for it may be on its way. Look on Money first.' using errcode = 'P0001'; end if;
    update app.invoice set reminded_at = now() where id = i.id;
  elsif v_do = 'void' then
    if i.status not in ('draft', 'sent') then raise exception 'A paid invoice is put right on Money.' using errcode = 'P0001'; end if;
    if length(v_why) < 5 then raise exception 'Say why it is cancelled.' using errcode = 'P0001'; end if;
    if app.transfer_reported(array[i.number]) or app.bank_may_be_for(i.number) then raise exception 'An e-Transfer for it may be on its way. Look on Money first.' using errcode = 'P0001'; end if;
    -- money that was taken back and is asked for again is let go on Money, which settles both
    if exists (select 1 from app.payment_back b where b.reference = i.number and b.settled_at is null) then raise exception 'Its payment was taken back. Press Let it go on Money.' using errcode = 'P0001'; end if;
    update app.invoice set status = 'void', void_why = v_why where id = i.id;
    update app.payment_request set status = 'canceled' where reference = i.number and status = 'open';
    update app.todo set done_at = now() where subject = 'invoice:' || i.id and done_at is null;
  else raise exception 'Choose what to do.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'invoice.' || v_do, i.id::text, jsonb_build_object('number', i.number, 'amount_cents', i.total_cents, 'reason', nullif(v_why, '')));
  return jsonb_build_object('ok', true, 'id', i.id, 'notices', case when v_do in ('send', 'remind') then jsonb_build_array(jsonb_build_object('code', 'invoice_sent', 'to', jsonb_build_array(i.to_email), 'data', jsonb_build_object(
    'first', app.first_name(i.to_name), 'number', i.number, 'total_cents', i.total_cents, 'currency', 'CAD', 'due_on', i.due_on, 'note', i.note, 'again', v_do = 'remind', 'overdue', i.due_on < app.toronto_today(), 'path', '/invoice/' || i.view_key))) else '[]'::jsonb end);
end $$;

-- the customer's page, and the start of a payment from it
create function app.api_invoice_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.invoice_json(i) || jsonb_build_object('reported', app.transfer_reported(array[i.number])) from app.invoice i where i.view_key = app.uuid_of(p, 'key') and i.status <> 'draft' $$;
create function app.api_invoice_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.invoice; v_id uuid;
begin
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  perform app.payreq_lock(coalesce((select x.number from app.invoice x where x.view_key = app.uuid_of(p, 'key')), ''));
  select * into i from app.invoice where view_key = app.uuid_of(p, 'key') and status <> 'draft' for update;
  if i.id is null then raise exception 'That invoice was not found.' using errcode = 'P0001'; end if;
  if i.status <> 'sent' or app.transfer_reported(array[i.number]) then return jsonb_build_object('nothing', true); end if;
  update app.payment_request set status = 'canceled' where reference = i.number and status = 'open';
  insert into app.payment_request (token_sha256, reference, kind, amount_cents, reason, expires_at) values (p ->> 'token_sha256', i.number, 'charge', i.total_cents, 'Invoice ' || i.number, now() + interval '2 hours') returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'reference', i.number, 'amount_cents', i.total_cents, 'currency', 'cad');
end $$;

-- paid, whichever way: the same link every other payment uses
create function app.invoice_paid() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.invoice;
begin
  update app.invoice set status = 'paid', paid_at = now(), payment_id = new.payment_id where number = new.reference and status = 'sent' returning * into i;
  if i.id is null then perform app.paid_for_nothing(new.reference, new.payment_id); return null; end if;
  update app.todo set done_at = now() where subject in ('invoice:' || i.id, 'etransfer:' || i.number) and done_at is null;
  update app.payment_request set notices = jsonb_build_array(jsonb_build_object('code', 'invoice_paid', 'to', jsonb_build_array(i.to_email), 'data', jsonb_build_object('first', app.first_name(i.to_name), 'number', i.number, 'total_cents', i.total_cents,
    'currency', 'CAD', 'how', app.paid_how(new.payment_id), 'path', '/invoice/' || i.view_key))) where id = new.id;
  perform app.act('money', 'Invoice ' || i.number || ' was paid', '/staff/invoices/' || i.id, 'paid', 'invoice', i.id::text);
  return null;
end $$;
create trigger payment_request_invoice_paid after update of status on app.payment_request for each row when (new.status = 'paid' and old.status is distinct from 'paid' and new.reference like 'AJV-%') execute function app.invoice_paid();

-- it is an open amount like every other: the matcher of bank emails, Waiting for an e-Transfer and the list of payments know it
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, $o$    when 'AJD' then$o$, $n$    when 'AJV' then (select i.total_cents from app.invoice i where i.number = p_ref and i.status = 'sent')
    when 'AJD' then$n$);
select pg_temp.patch_fn('app.back_left(text)'::regprocedure, $o$      when 'AJB' then$o$, $n$      when 'AJV' then (select i.total_cents from app.invoice i where i.number = p_ref and i.status = 'sent')
      when 'AJB' then$n$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $o$where i.status = 'open')
  select$o$, $n$where i.status = 'open'
    union all select i.number, null, coalesce(i.to_company, i.to_name), i.total_cents, 'CAD', null, null, 'Invoice ' || i.number from app.invoice i where i.status = 'sent')
  select$n$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $o$when r.ref like 'AJB-%' then '/staff/companies'$o$, $n$when r.ref like 'AJB-%' then '/staff/companies' when r.ref like 'AJV-%' then (select '/staff/invoices/' || i.id from app.invoice i where i.number = r.ref)$n$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $o$when r.ref like 'AJS-%' then '/account/orders'$o$, $n$when r.ref like 'AJS-%' then '/account/orders' when r.ref like 'AJV-%' then (select '/invoice/' || i.view_key from app.invoice i where i.number = r.ref)$n$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $o$where i.number = r.ref) else a.email end$o$, $n$where i.number = r.ref) when r.ref like 'AJV-%' then (select i.to_email from app.invoice i where i.number = r.ref) else a.email end$n$);
select pg_temp.patch_fn('app._bank_paid(date)'::regprocedure, $o$where i.number = y.reference)], null)$o$, $n$where i.number = y.reference), (select coalesce(i.to_company, i.to_name) from app.invoice i where i.number = y.reference)], null)$n$);
select pg_temp.patch_fn('app.d_etransfers(jsonb)'::regprocedure, $o$'what', x.reason, 'payer', a.name$o$, $n$'what', x.reason, 'payer', coalesce(a.name, (select i.to_name from app.invoice i where i.number = x.reference))$n$);
select pg_temp.patch_fn('app.d_etransfers(jsonb)'::regprocedure, $o$'reference', y.reference, 'payer', a.name$o$, $n$'reference', y.reference, 'payer', coalesce(a.name, (select i.to_name from app.invoice i where i.number = y.reference))$n$);
select pg_temp.patch_fn('app.api_owed_view(jsonb)'::regprocedure, $o$  union all select app.back_view(p)$o$, $n$  union all select jsonb_build_object('number', f.reference, 'kind', 'invoice', 'title', 'Invoice ' || i.number, 'amount_cents', f.amount_cents, 'currency', 'CAD', 'status', f.status, 'still_cents', app.owed_cents(f.reference), 'sent', f.sent_at is not null, 'back', '/invoice/' || i.view_key)
    from app.payment_request f join app.invoice i on i.number = f.reference where f.token_sha256 = p ->> 'token_sha256'
  union all select app.back_view(p)$n$);
select pg_temp.patch_fn('app.payreq_settle(uuid, jsonb)'::regprocedure, $o$'^AJ[MEXD]-'$o$, $n$'^AJ[MEXDV]-'$n$);
select pg_temp.patch_fn('app.ledger_parts(text, text)'::regprocedure, $o$  elsif p_ref like 'AJB-%' then$o$, $n$  elsif p_ref like 'AJV-%' then
    return (select jsonb_build_array(jsonb_build_object('a', '4040', 'cents', i.subtotal_cents), jsonb_build_object('a', '2100', 'cents', i.tax_cents)) from app.invoice i where i.number = p_ref);
  elsif p_ref like 'AJB-%' then$n$);
select pg_temp.patch_fn('app.payment_fix_who(text, uuid)'::regprocedure, $o$    else (select$o$, $n$    when p_ref like 'AJV-%' then (select jsonb_build_object('email', i.to_email, 'first', app.first_name(i.to_name)) from app.invoice i where i.number = p_ref)
    else (select$n$);

-- ================================================================== Finance records any payment, split over what it pays
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$v_owed bigint;
begin$o$, $n$v_owed bigint;
  v_method text := coalesce(nullif(p ->> 'method', ''), 'etransfer'); v_label text;
begin$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  if length(v_bank) not between 4 and 40 then raise$o$, $n$  if v_method not in ('etransfer', 'bank', 'cheque', 'cash', 'other') then raise exception 'Choose how the payment was made.' using errcode = 'P0001'; end if;
  -- the number of a cheque is kept in the note: two banks can use the same one
  v_label := left(concat_ws('. ', case v_method when 'etransfer' then 'e-Transfer ' || v_bank when 'bank' then 'Bank transfer' when 'cheque' then concat_ws(' ', 'Cheque', nullif(v_bank, '')) when 'cash' then 'Cash' end, nullif(btrim(p ->> 'note'), '')), 500);
  if v_method <> 'etransfer' then v_bank := case when v_method = 'bank' and length(v_bank) between 4 and 40 then v_bank end;
  elsif length(v_bank) not between 4 and 40 then raise$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$'^AJ[MEXD]-'$o$, $n$'^AJ[MEXDV]-'$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  if not app._bank_writing() then perform app._bank_twice($o$, $n$  if not app._bank_writing() and v_method in ('etransfer', 'bank') then perform app._bank_twice($n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$'method', 'etransfer', 'amount_cents', v_amount, 'note', 'e-Transfer ' || v_bank, 'bank_ref'$o$, $n$'method', v_method, 'amount_cents', v_amount, 'note', v_label, 'bank_ref'$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  if upper(v_cur) <> 'CAD' then raise$o$, $n$  if upper(v_cur) <> 'CAD' and v_method <> 'etransfer' then raise exception '% is in %, and a payment recorded by hand is in Canadian dollars. Ask the customer to pay % by card.', v_ref, upper(v_cur), v_ref using errcode = 'P0001'; end if;
  if upper(v_cur) <> 'CAD' then raise$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$case when app._bank_writing() then nullif(p ->> 'bank_ref', '') end$o$, $n$nullif(p ->> 'bank_ref', '')$n$);

-- one amount for one record: {payment_id, notices}
create function app.hand_one(p_ref text, p_cents bigint, p_method text, p_bank text, p_note text, p_anyway text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.company_invoice; v jsonb; v_bank text := upper(regexp_replace(coalesce(p_bank, ''), '\s', '', 'g'));
begin
  if p_ref not like 'AJB-%' then
    v := app.d_etransfer_record(jsonb_build_object('reference', p_ref, 'amount', app.dollars(p_cents), 'bank_ref', p_bank, 'method', p_method, 'note', p_note, 'anyway', p_anyway));
    return jsonb_build_object('payment_id', v -> 'payment_id', 'notices', '[]'::jsonb);
  end if;
  select * into i from app.company_invoice where number = p_ref for update;
  if i.id is null or i.status <> 'open' then raise exception 'Nothing is open on %.', p_ref using errcode = 'P0001'; end if;
  if upper(i.currency) <> 'CAD' then raise exception '% is in %, and the amounts here are in Canadian dollars. Record it on Companies.', p_ref, upper(i.currency) using errcode = 'P0001'; end if;
  if i.total_cents <> p_cents then raise exception '% is waiting for exactly $%.', p_ref, app.dollars(i.total_cents) using errcode = 'P0001'; end if;
  if p_method = 'etransfer' and length(v_bank) not between 4 and 40 then raise exception 'Enter the bank''s reference number of the e-Transfer.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.payment where upper(bank_ref) = v_bank) then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001'; end if;
  v := app.d_company_paid(jsonb_build_object('id', i.id, 'method', p_method, 'anyway', p_anyway, 'note', concat_ws('. ', 'Company invoice ' || i.number || case when p_method = 'cheque' and v_bank <> '' then ', cheque ' || v_bank else '' end, p_note),
    'bank_ref', case when p_method in ('etransfer', 'bank') and length(v_bank) between 4 and 40 then v_bank end));
  return jsonb_build_object('payment_id', (select payment_id from app.company_invoice where id = i.id), 'notices', coalesce(v -> 'notices', '[]'::jsonb));
end $$;

-- p: method, bank_ref, note, reference_1..4, amount_1..4, anyway. All of it or nothing.
create function app.d_payment_hand(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer; v_ref text; v_cents integer; v_refs text[] := '{}'; v_all bigint[] := '{}'; v_method text := coalesce(p ->> 'method', ''); v_raw text := upper(regexp_replace(coalesce(p ->> 'bank_ref', ''), '\s', '', 'g')); v_note text := nullif(btrim(left(coalesce(p ->> 'note', ''), 300)), '');
  v jsonb; v_notices jsonb := '[]'; v_mail app.bank_receipt; v_sum bigint := 0;
begin
  perform app.need_role('admin', 'finance');
  if v_method not in ('etransfer', 'bank', 'cheque', 'cash') then raise exception 'Choose how the payment was made.' using errcode = 'P0001'; end if;
  for n in 1..4 loop
    v_ref := upper(btrim(coalesce(p ->> ('reference_' || n), ''))); v_cents := app.cents_of(p ->> ('amount_' || n));
    continue when v_ref = '' and v_cents is null;
    if v_ref !~ '^AJ[A-Z]?-[0-9]+$' then raise exception 'Line %: type the reference, like AJ-1001.', n using errcode = 'P0001'; end if;
    if coalesce(v_cents, 0) <= 0 then raise exception 'Line %: enter the amount for %.', n, v_ref using errcode = 'P0001'; end if;
    if v_ref = any (v_refs) then raise exception '% is on two lines.', v_ref using errcode = 'P0001'; end if;
    v_refs := v_refs || v_ref; v_all := v_all || v_cents::bigint; v_sum := v_sum + v_cents;
  end loop;
  if cardinality(v_refs) = 0 then raise exception 'Enter a reference and an amount.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  if v_method in ('etransfer', 'bank') and cardinality(v_refs) > 1 and v_raw <> '' then
    if length(v_raw) > 38 then raise exception 'Enter the bank''s reference number of the e-Transfer.' using errcode = 'P0001'; end if;
    select * into v_mail from app.bank_receipt b where b.bank_reference = regexp_replace(v_raw, '[^A-Z0-9]', '', 'g') for update;
    if v_mail.status = 'recorded' then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001'; end if;
    if v_mail.id is not null and v_mail.amount_cents <> v_sum then raise exception 'The bank''s email says $%, and these lines add up to $%.', app.dollars(v_mail.amount_cents), app.dollars(v_sum) using errcode = 'P0001'; end if;
  end if;
  for n in 1..cardinality(v_refs) loop
    -- each part keeps the bank's reference; the second one and on get a number behind it, since a reference is used once
    v := app.hand_one(v_refs[n], v_all[n], v_method, v_raw || case when n > 1 and v_raw <> '' and v_method in ('etransfer', 'bank') then '-' || n else '' end,
      nullif(concat_ws('. ', case when cardinality(v_refs) > 1 then 'Part of $' || app.dollars(v_sum) || ' for ' || array_to_string(v_refs, ', ') end, v_note), ''), p ->> 'anyway');
    v_notices := v_notices || (v -> 'notices');
  end loop;
  if v_mail.status = 'new' then
    update app.bank_receipt set status = 'ignored', how = 'by a person', note = left('Split over ' || array_to_string(v_refs, ', ') || '.', 500), settled_by = app.me(), settled_at = now() where id = v_mail.id;
    perform app._bank_todo_close(v_mail.id::text);
    perform app._bank_unproven_close();
  end if;
  return jsonb_build_object('ok', true, 'references', to_jsonb(v_refs), 'total_cents', v_sum, 'notices', v_notices);
exception when unique_violation then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001';
end $$;

-- put right: cash, a cheque and a bank transfer are moved too, and an invoice owes again
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$    if y.method <> 'etransfer' or y.bank_ref is null then$o$, $n$    if y.method = 'etransfer' and y.bank_ref is null then$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$    v_new := app._bank_record(v_to, y.captured_cents, (y.created_at at time zone 'America/Toronto')::date, y.bank_ref, app.me())::uuid;$o$, $n$    if y.method = 'etransfer' then v_new := app._bank_record(v_to, y.captured_cents, (y.created_at at time zone 'America/Toronto')::date, y.bank_ref, app.me())::uuid;
    else v_new := (app.hand_one(v_to, y.captured_cents, y.method, y.bank_ref, null, 'true') ->> 'payment_id')::uuid; end if;$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$'AJT', 'AJB') then raise exception 'This payment added$o$, $n$'AJT', 'AJB', 'AJV') then raise exception 'This payment added$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$v_title := 'Tip ' || v_ref; v_first := t.request_id;$o$, $n$v_title := 'Tip ' || v_ref; v_first := t.request_id;
  elsif v_k = 'AJV' then v_title := 'Invoice ' || v_ref;$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$  elsif v_k = 'AJD' then perform app.change_put(q.id, v_parts);$o$, $n$  elsif v_k = 'AJD' then perform app.change_put(q.id, v_parts);
  elsif v_k = 'AJV' then update app.invoice set status = 'sent', paid_at = null, payment_id = null, overdue_told_at = null, due_on = greatest(due_on, app.toronto_today() + 3) where number = v_ref;$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$set status = 'void' where number = b.reference and status = 'open';$o$, $n$set status = 'void' where number = b.reference and status = 'open';
    elsif v_k = 'AJV' then update app.invoice set status = 'void', void_why = v_why where number = b.reference and status = 'sent';$n$);

-- ================================================================== a reported e-Transfer that is not found
-- locks-ok: payment_request holds a few hundred rows, and what is put in hand_payout below is one row for each payout Finance made by hand
alter table app.payment_request add column chased_at timestamptz;
create function app.etransfer_chase() returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare f record; v_out jsonb := '[]'; v_days integer := greatest(coalesce(app.setting_int('etransfer_chase_days'), 2), 1); v_mail boolean := coalesce(app.setting_bool('etransfer_chase_on'), false);
begin
  if v_mail and extract(hour from now() at time zone 'America/Toronto') not between 9 and 19 then return v_out; end if;
  for f in select x.*, o.cents, o.email, o.title, o.path, o.party_id as who from (select distinct on (r.reference) r.* from app.payment_request r where r.kind = 'charge' and r.created_at > now() - interval '60 days' order by r.reference, r.created_at desc) x
             join app.owed_open() o on o.ref = x.reference
            where x.sent_at < now() - make_interval(days => v_days) and x.status in ('open', 'expired') and x.intent_id is null and (x.chased_at is null or x.chased_at < x.sent_at) limit 50 loop
    continue when app.bank_may_be_for(f.reference);  -- its email waits for a person already
    update app.payment_request set chased_at = now() where id = f.id;
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('', 1, 'payment', 'etransfer_sent', 'finance', '/staff/money?on=' || f.reference, 'etransfer:' || f.reference) on conflict (subject) where done_at is null do nothing;
    update app.todo set title = 'The e-Transfer of $' || app.dollars(f.cents) || ' for ' || f.reference || ' was reported on ' || to_char(f.sent_at at time zone 'America/Toronto', 'FMMonth FMDD') || ' and is not here',
        detail = case when v_mail and f.email is not null then 'We asked the customer to check it with their bank. ' else '' end || 'Look in the bank once more. Is it not there? Press An e-Transfer did not work on Money: the customer reads why and how to pay again.'
      where subject = 'etransfer:' || f.reference and done_at is null;
    if v_mail and f.email is not null then
      v_out := v_out || jsonb_build_array(jsonb_build_object('code', 'renter_etransfer_not_found', 'to', jsonb_build_array(f.email), 'data', jsonb_build_object('first', (select app.first_name(a.name) from app.account a where a.id = f.who and f.reference not like 'AJB-%'),
        'reference', f.reference, 'title', f.title, 'amount_cents', f.cents, 'currency', 'CAD', 'sent_on', (f.sent_at at time zone 'America/Toronto')::date, 'send_to', nullif(app.setting('etransfer_email') #>> '{}', ''), 'path', f.path)));
    end if;
  end loop;
  return v_out;
end $$;

-- ================================================================== the monthly statement of a lister
create table app.statement (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null references app.account (id) on delete cascade,
  month         date not null check (extract(day from month) = 1),
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  status        text not null default 'draft' check (status in ('draft', 'sent')),
  carried_cents bigint not null default 0, -- what was open before this month
  net_cents     bigint not null default 0, -- what Ajar owes the lister at the end of it; below zero: what comes off later earnings
  waiting       jsonb not null default '[]', -- earned, and the customer has not paid for it: shown, never counted
  note          text check (length(note) <= 500),
  made_by       uuid references app.staff (id) on delete set null,
  sent_by       uuid references app.staff (id) on delete set null, -- who approved it
  sent_at       timestamptz,
  created_at    timestamptz not null default now(),
  unique (account_id, currency, month),
  check ((status = 'sent') = (sent_at is not null))
);
create index statement_made_by on app.statement (made_by);
create index statement_sent_by on app.statement (sent_by);
create index statement_month on app.statement (month);
-- Every rental, sale, tip, fee and payout once: a later statement holds only the difference, when the amount changed since.
create table app.statement_line (
  id               uuid primary key default gen_random_uuid(),
  statement_id     uuid not null references app.statement (id) on delete cascade,
  kind             text not null check (kind in ('rental', 'sale', 'tip', 'fee', 'payout')),
  ref              text not null check (length(ref) between 1 and 200),
  title            text not null check (length(title) <= 300),
  on_day           date not null,
  gross_cents      bigint not null default 0,
  commission_cents bigint not null default 0,
  cents            bigint not null,
  before           boolean not null default false, -- from before the first statement: part of what was carried in
  correction       boolean not null default false,
  unique (statement_id, kind, ref)
);
alter table app.statement enable row level security;
alter table app.statement_line enable row level security;
revoke all on app.statement, app.statement_line from public, anon, authenticated, service_role;
-- what ran for a month by itself, once
create table app.books_month (month date primary key, drafted_at timestamptz, expenses_at timestamptz);
alter table app.books_month enable row level security;
revoke all on app.books_month from public, anon, authenticated, service_role;

-- ================================================================== what the team pays a lister by hand
-- A late charge or extra days collected after the payout have no payout of their own. Each one is a line here: open, then paid by a person.
create sequence app.hand_payout_number start 1001;
create table app.hand_payout (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default 'PH-' || nextval('app.hand_payout_number'),
  request_id  uuid not null references app.rent_request (id) on delete cascade,
  item        text not null check (item ~ '^AJ[XE]-[0-9]+$'), -- the charge or the extra days
  payment_id  uuid references app.payment (id) on delete set null, -- what the customer paid it with; null: from the deposit hold
  cents       bigint not null check (cents > 0),
  paid_to     uuid references app.account (id) on delete set null,
  paid_on     date,
  bank_ref    text check (length(bank_ref) between 2 and 80),
  recorded_by uuid references app.staff (id) on delete set null,
  recorded_at timestamptz,
  created_at  timestamptz not null default now(),
  check ((paid_on is null) = (recorded_at is null)),
  check ((paid_on is null) = (bank_ref is null))
);
create index hand_payout_request on app.hand_payout (request_id);
create index hand_payout_payment on app.hand_payout (payment_id);
create index hand_payout_paid_to on app.hand_payout (paid_to);
create index hand_payout_recorded_by on app.hand_payout (recorded_by);
create index hand_payout_open on app.hand_payout (item) where paid_on is null;
alter table app.hand_payout enable row level security;
revoke all on app.hand_payout from public, anon, authenticated, service_role;
revoke all on sequence app.hand_payout_number from public, anon, authenticated, service_role;
-- what was asked for before this: the amounts are in the to do; a to do that is done means it was paid
insert into app.hand_payout (request_id, item, cents, paid_to, paid_on, bank_ref, recorded_at, created_at)
  select x.request_id, x.item, x.cents, case when x.done_at is not null then q.lister_id end, (x.done_at at time zone 'America/Toronto')::date, case when x.done_at is not null then 'To do done' end, x.done_at, x.created_at
    from (select t.done_at, t.created_at, coalesce(c.request_id, e.request_id) as request_id, coalesce(c.number, e.number) as item,
              (select sum(case when m[1] = 'Not the ' then -1 else 1 end * app.cents_of(replace(m[2], ',', ''))) from regexp_matches(split_part(t.title, 'pay the lister ', 2), '(Not the )?\$?([0-9][0-9,]*\.[0-9]{2})', 'g') m) as cents
            from app.todo t left join app.claim c on t.subject = 'claim-payout:' || c.id left join app.rental_extension e on t.subject = 'extra-days-payout:' || e.id
           where t.kind in ('claim_payout', 'extra_days_payout') and not exists (select 1 from app.payment_back b where b.reference = coalesce(c.number, e.number) and b.at = t.done_at)) x
    join app.rent_request q on q.id = x.request_id where x.cents > 0;
update app.todo t set url = '/staff/statements?on=' || x.number from (select 'claim-payout:' || id as subject, number from app.claim union all select 'extra-days-payout:' || id, number from app.rental_extension) x
 where x.subject = t.subject and t.kind in ('claim_payout', 'extra_days_payout') and t.done_at is null;

select pg_temp.patch_fn('app.api_claim_captured(jsonb)'::regprocedure, $o$  if v_paid_out then
$o$, $n$  if v_paid_out then
    insert into app.hand_payout (request_id, item, payment_id, cents) values (c.request_id, c.number, y.id, v_got);
$n$);
select pg_temp.patch_fn('app.api_claim_captured(jsonb)'::regprocedure, $o$'claim_payout', 'finance', '/staff/claims/' || c.id$o$, $n$'claim_payout', 'finance', '/staff/statements?on=' || c.number$n$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$        if q.payout_id is not null then
$o$, $n$        if q.payout_id is not null and coalesce((e.quote ->> 'lister_earnings_cents')::bigint, 0) > 0 then
          insert into app.hand_payout (request_id, item, payment_id, cents) values (q.id, e.number, y.id, (e.quote ->> 'lister_earnings_cents')::bigint);
$n$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$'extra_days_payout', 'finance', '/staff/requests/' || q.id$o$, $n$'extra_days_payout', 'finance', '/staff/statements?on=' || e.number$n$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$b.settled_payment = y.id and b.in_payout) then
$o$, $n$b.settled_payment = y.id and b.in_payout) then
        insert into app.hand_payout (request_id, item, payment_id, cents) values (q.id, c.number, y.id, y.captured_cents);
$n$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$'claim_payout', 'finance', '/staff/claims/' || c.id$o$, $n$'claim_payout', 'finance', '/staff/statements?on=' || c.number$n$);
-- the customer's payment is taken back: a part the lister has is known from its record, a part that is not paid yet is not paid
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$where k.settled_payment = y.id order by k.at desc limit 1), false);
$o$, $n$where k.settled_payment = y.id order by k.at desc limit 1), false) or exists (select 1 from app.hand_payout h where h.payment_id = y.id and h.paid_on is not null);
$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$where subject = 'claim-payout:' || m.id and done_at is null;
$o$, $n$where subject = 'claim-payout:' || m.id and done_at is null;
      delete from app.hand_payout where payment_id = y.id and paid_on is null;
      update app.todo set done_at = now() where subject = 'claim-payout:' || m.id and done_at is null and not exists (select 1 from app.hand_payout h where h.item = v_ref and h.paid_on is null);
$n$);
-- extra days that are let go and were not in the payout: the lister does not earn them, and the payout stays as it is
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$b app.payment_back; i app.company_invoice;$o$, $n$b app.payment_back; v_hp app.hand_payout; i app.company_invoice;$n$);
select pg_temp.patch_fn('app.d_payment_fix(jsonb)'::regprocedure, $o$    perform app.back_ask(b.id);
$o$, $n$    if v_k = 'AJE' then
      perform 1 from app.rent_request where id = b.request_id for update;
      delete from app.hand_payout where item = b.reference and paid_on is null returning * into v_hp;
      if v_hp.id is not null then
        update app.rent_request set lister_earnings_cents = greatest(coalesce(lister_earnings_cents, 0) - v_hp.cents, 0) where id = v_hp.request_id;
        update app.todo set done_at = now() where subject = 'extra-days-payout:' || (select e.id from app.rental_extension e where e.number = b.reference) and done_at is null;
      end if;
    end if;
    if v_hp.id is null then perform app.back_ask(b.id); end if;
$n$);
-- the balance counts it: not withdrawn while it is open, paid out once it is recorded
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$where o.id = e.payout_id) <> 'canceled'), 0),$o$, $n$where o.id = e.payout_id) <> 'canceled'), 0)
      - (select coalesce(sum(h.cents), 0) from app.hand_payout h join app.rent_request q on q.id = h.request_id join app.payout o on o.id = q.payout_id where q.lister_id = p_lister and h.paid_on is null and o.status <> 'canceled'),
    'by_hand_cents', (select coalesce(sum(h.cents), 0) from app.hand_payout h join app.rent_request q on q.id = h.request_id where q.lister_id = p_lister and h.paid_on is null),$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$where o.party_id = p_lister and o.status = 'sent'), 0),$o$, $n$where o.party_id = p_lister and o.status = 'sent'), 0) + (select coalesce(sum(h.cents), 0) from app.hand_payout h where h.paid_to = p_lister and h.paid_on is not null),$n$);

-- Finance paid it: a record only. p: id, day, bank_ref
create function app.hand_payout_paid(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare h app.hand_payout; q app.rent_request; v_day date; v_ref text := btrim(left(coalesce(p ->> 'bank_ref', ''), 80));
begin
  begin v_day := coalesce(nullif(p ->> 'day', '')::date, app.toronto_today()); exception when others then raise exception 'Enter the date as a day, like 2027-01-31.' using errcode = 'P0001'; end;
  -- the rental first, as every payment does
  select * into q from app.rent_request where id = (select x.request_id from app.hand_payout x where x.id = app.uuid_of(p, 'id')) for update;
  select * into h from app.hand_payout where id = app.uuid_of(p, 'id') for update;
  if h.id is null then raise exception 'That is not open any more.' using errcode = 'P0001'; end if;
  if h.paid_on is not null then raise exception 'This is recorded as paid already.' using errcode = 'P0001'; end if;
  if app.back_open(q.number) then raise exception 'The customer''s payment was taken back. Settle that on Money first.' using errcode = 'P0001'; end if;
  if v_day > app.toronto_today() or v_day < (h.created_at at time zone 'America/Toronto')::date then raise exception 'Enter the day you paid it: from the day the customer paid to today.' using errcode = 'P0001'; end if;
  if length(v_ref) < 2 then raise exception 'Enter the reference of your payment.' using errcode = 'P0001'; end if;
  update app.hand_payout set paid_on = v_day, bank_ref = v_ref, paid_to = q.lister_id, recorded_by = app.me(), recorded_at = now() where id = h.id;
  update app.todo t set done_at = now() where t.done_at is null and t.subject in (select 'claim-payout:' || c.id from app.claim c where c.number = h.item union all select 'extra-days-payout:' || e.id from app.rental_extension e where e.number = h.item)
    and not exists (select 1 from app.hand_payout x where x.item = h.item and x.paid_on is null);
  perform app.ledger_post('hand_payout:' || h.id, 'payout', v_day, h.number, 'Paid to the lister by hand for ' || h.item, jsonb_build_array(jsonb_build_object('a', '2000', 'party', q.lister_id, 'cents', app.ledger_base(h.cents, q.currency, v_day)),
    jsonb_build_object('a', '1010', 'cents', -app.ledger_base(h.cents, q.currency, v_day))), app.me());
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payout.by_hand', h.id::text, jsonb_build_object('number', h.number, 'item', h.item, 'rental', q.number, 'amount_cents', h.cents, 'day', v_day, 'bank_ref', v_ref));
  return jsonb_build_object('ok', true);
end $$;

-- what the lister earned and got, as it stands now: the same rows as their balance and their payouts
create function app.statement_items(p_lister uuid) returns table (currency text, kind text, ref text, title text, on_day date, gross bigint, commission bigint, cents bigint)
language sql stable security definer set search_path = app, pg_temp as $$
  select upper(q.currency), 'rental', q.number, (select l.title from app.listing l where l.id = q.listing_id), (coalesce(q.closed_at, q.paid_at, q.created_at) at time zone 'America/Toronto')::date, (q.lister_earnings_cents + coalesce(q.commission_cents, 0))::bigint, coalesce(q.commission_cents, 0)::bigint, q.lister_earnings_cents::bigint
    from app.rent_request q where q.lister_id = p_lister and q.status in ('closed', 'cancelled') and coalesce(q.lister_earnings_cents, 0) > 0 and (q.payout_id is not null or ((q.payment_id is not null or app.back_decided(q.number)) and not app.back_open(q.number) and app.change_due_cents(q) <= 0))
  union all select upper(o.currency), 'sale', o.number, o.title, (coalesce(o.closed_at, o.paid_at) at time zone 'America/Toronto')::date, (o.lister_earnings_cents + coalesce(o.commission_cents, 0))::bigint, coalesce(o.commission_cents, 0)::bigint, o.lister_earnings_cents::bigint
    from app.sale_order o where o.lister_id = p_lister and o.status = 'closed' and o.lister_earnings_cents > 0 and (o.payout_id is not null or ((o.payment_id is not null or app.back_decided(o.number)) and not app.back_open(o.number)))
  union all select upper(t.currency), 'tip', t.number, 'Tip on ' || q.number, (t.paid_at at time zone 'America/Toronto')::date, t.cents::bigint, 0::bigint, t.cents::bigint
    from app.tip t join app.rent_request q on q.id = t.request_id where t.lister_id = p_lister and t.status = 'paid' and (t.payout_id is not null or not app.back_open(t.number))
  union all select upper(q.currency), 'fee', q.number, 'Ajar fees on ' || q.number || ', paid to you in cash', (f.created_at at time zone 'America/Toronto')::date, 0::bigint, 0::bigint, -f.amount_cents
    from app.lister_fee_due f join app.rent_request q on q.id = f.rent_request_id where f.lister_id = p_lister
  union all select upper(y.currency), 'payout', y.reference, 'Paid out for ' || y.reference, (y.sent_at at time zone 'America/Toronto')::date, 0::bigint, 0::bigint, -(y.amount_cents - y.reversed_cents)
    from app.payout y where y.party_id = p_lister and y.status in ('sent', 'reversed') and y.sent_at is not null
  union all select upper(q.currency), 'payout', h.number, 'Paid out by hand for ' || h.item || ' on ' || q.number || ' (' || h.bank_ref || ')', h.paid_on, 0::bigint, 0::bigint, -h.cents
    from app.hand_payout h join app.rent_request q on q.id = h.request_id where h.paid_to = p_lister and h.paid_on is not null $$;

create function app.statement_waiting(p_lister uuid, p_currency text, p_end date) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('ref', q.number, 'title', (select l.title from app.listing l where l.id = q.listing_id), 'cents', q.lister_earnings_cents, 'why', case when app.back_open(q.number) then 'The payment did not reach us.'
      when q.payment_plan = 'invoice' and q.payment_id is null then 'The company has not paid its invoice yet.' else 'The renter still owes a part of it.' end) order by q.number), '[]')
    from app.rent_request q where q.lister_id = p_lister and upper(q.currency) = p_currency and q.status = 'closed' and q.payout_id is null and coalesce(q.lister_earnings_cents, 0) > 0 and (q.closed_at at time zone 'America/Toronto')::date < p_end
     and (app.back_open(q.number) or app.change_due_cents(q) > 0 or (q.payment_plan = 'invoice' and q.payment_id is null)) $$;

-- Draft one month for one lister, or draft it again. Answers how many statements wait for approval.
create function app.statement_draft(p_account uuid, p_month date, p_staff uuid) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; s app.statement; v_prev app.statement; v_end date := (p_month + interval '1 month')::date; n integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('app.statement:' || p_account));
  for r in select distinct i.currency from app.statement_items(p_account) i union select distinct x.currency from app.statement x where x.account_id = p_account loop
    -- one after the other: a month is drafted once the month before is sent, and never under one that is there already
    continue when exists (select 1 from app.statement x where x.account_id = p_account and x.currency = r.currency and (x.month > p_month or (x.month < p_month and x.status = 'draft') or (x.month = p_month and x.status = 'sent')));
    select * into v_prev from app.statement x where x.account_id = p_account and x.currency = r.currency and x.month < p_month order by x.month desc limit 1;
    insert into app.statement (account_id, month, currency, made_by) values (p_account, p_month, r.currency, p_staff)
      on conflict (account_id, currency, month) do update set created_at = now(), made_by = excluded.made_by where app.statement.status = 'draft' returning * into s;
    continue when s.id is null;  -- approved and sent this moment: it stays as it is
    delete from app.statement_line where statement_id = s.id;
    insert into app.statement_line (statement_id, kind, ref, title, on_day, gross_cents, commission_cents, cents, before, correction)
      select s.id, coalesce(i.kind, o.kind), coalesce(i.ref, o.ref), left(coalesce(i.title, o.title), 300), case when o.ref is null then i.on_day else v_end - 1 end,
          coalesce(i.gross, 0) - coalesce(o.gross, 0), coalesce(i.commission, 0) - coalesce(o.commission, 0), coalesce(i.cents, 0) - coalesce(o.cents, 0), v_prev.id is null and i.on_day < p_month, o.ref is not null
        from (select * from app.statement_items(p_account) z where z.currency = r.currency) i
        full join (select l.kind, l.ref, (array_agg(l.title order by x.month desc))[1] as title, sum(l.gross_cents)::bigint as gross, sum(l.commission_cents)::bigint as commission, sum(l.cents)::bigint as cents
                     from app.statement_line l join app.statement x on x.id = l.statement_id where x.account_id = p_account and x.currency = r.currency and x.id <> s.id group by 1, 2) o on o.kind = i.kind and o.ref = i.ref
       where (o.ref is not null or i.on_day < v_end) and coalesce(i.cents, 0) <> coalesce(o.cents, 0);
    if not exists (select 1 from app.statement_line l where l.statement_id = s.id and not l.before) then delete from app.statement where id = s.id; continue; end if;
    update app.statement set waiting = app.statement_waiting(p_account, r.currency, v_end), carried_cents = case when v_prev.id is null then coalesce((select sum(l.cents) from app.statement_line l where l.statement_id = s.id and l.before), 0) else v_prev.net_cents end where id = s.id;
    update app.statement set net_cents = carried_cents + coalesce((select sum(l.cents) from app.statement_line l where l.statement_id = s.id and not l.before), 0) where id = s.id;
    n := n + 1;
  end loop;
  return n;
end $$;
create function app.statement_draft_all(p_month date, p_staff uuid) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; n integer := 0;
begin
  for r in select x.id from (select lister_id as id from app.rent_request where status in ('closed', 'cancelled') and coalesce(lister_earnings_cents, 0) > 0 union select lister_id from app.sale_order where status = 'closed' union select lister_id from app.tip where status = 'paid'
      union select lister_id from app.lister_fee_due union select party_id from app.payout where status in ('sent', 'reversed')) x order by x.id loop
    n := n + app.statement_draft(r.id, p_month, p_staff);
  end loop;
  return n;
end $$;
create function app.statement_json(s app.statement) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', s.id, 'month', s.month, 'currency', s.currency, 'status', s.status, 'carried_cents', s.carried_cents, 'net_cents', s.net_cents, 'waiting', s.waiting, 'note', s.note, 'sent_at', s.sent_at, 'lister', (select a.name from app.account a where a.id = s.account_id),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'ref', l.ref, 'title', l.title, 'on_day', l.on_day, 'gross_cents', l.gross_cents, 'commission_cents', l.commission_cents, 'cents', l.cents, 'correction', l.correction) order by l.on_day, l.ref), '[]')
      from app.statement_line l where l.statement_id = s.id and not l.before)) $$;

create function app.d_statements(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  if p ? 'id' then return (select app.statement_json(s) || jsonb_build_object('account_id', s.account_id, 'email', a.email, 'approved_by', (select t.name from app.staff t where t.id = s.sent_by)) from app.statement s join app.account a on a.id = s.account_id where s.id = app.uuid_of(p, 'id')); end if;
  return jsonb_build_object('on', coalesce(app.setting_bool('statements_on'), false), 'last_month', (date_trunc('month', app.toronto_today()) - interval '1 month')::date, 'today', app.toronto_today(),
    'by_hand', (select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'item', h.item, 'rental', q.number, 'request_id', q.id, 'lister', a.name, 'account_id', a.id, 'cents', h.cents, 'currency', upper(q.currency), 'since', (h.created_at at time zone 'America/Toronto')::date, 'wait', app.back_open(q.number)) order by h.created_at), '[]')
      from app.hand_payout h join app.rent_request q on q.id = h.request_id join app.account a on a.id = q.lister_id where h.paid_on is null),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'month', s.month, 'lister', a.name, 'account_id', a.id, 'currency', s.currency, 'status', s.status, 'carried_cents', s.carried_cents, 'net_cents', s.net_cents, 'sent_at', s.sent_at,
        'waiting_cents', (select coalesce(sum((w ->> 'cents')::bigint), 0) from jsonb_array_elements(s.waiting) w)) order by s.status, s.month desc, a.name), '[]') from (select * from app.statement order by status, month desc, created_at desc limit 500) s join app.account a on a.id = s.account_id));
end $$;
-- p.do: draft (month as 2027-01: everybody), again (one draft), note, send (one), send_all (month), paid (a payout by hand: id, day, bank_ref)
create function app.d_statement_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare s app.statement; v_do text := coalesce(p ->> 'do', ''); v_month date; n integer; v_notices jsonb;
begin
  perform app.need_role('admin', 'finance');
  if v_do in ('draft', 'send_all') then
    if coalesce(p ->> 'month', '') !~ '^20[0-9]{2}-(0[1-9]|1[0-2])' then raise exception 'Choose a month.' using errcode = 'P0001'; end if;
    v_month := (left(p ->> 'month', 7) || '-01')::date;
    if v_month >= date_trunc('month', app.toronto_today())::date then raise exception 'That month is not over yet.' using errcode = 'P0001'; end if;
  elsif v_do = 'paid' then return app.hand_payout_paid(p);
  else
    -- in the order the drafting takes them
    if v_do = 'again' then perform pg_advisory_xact_lock(hashtext('app.statement:' || (select x.account_id from app.statement x where x.id = app.uuid_of(p, 'id')))); end if;
    select * into s from app.statement where id = app.uuid_of(p, 'id') for update;
    if s.id is null then raise exception 'That statement was not found.' using errcode = 'P0001'; end if;
    if s.status <> 'draft' then raise exception 'This statement is sent, so it stays as it is. What changed since is on the next one.' using errcode = 'P0001'; end if;
  end if;
  if v_do = 'draft' then
    n := app.statement_draft_all(v_month, app.me());
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'statement.draft', to_char(v_month, 'YYYY-MM'), jsonb_build_object('count', n));
    return jsonb_build_object('ok', true, 'count', n);
  elsif v_do = 'again' then
    n := app.statement_draft(s.account_id, s.month, app.me());
    return jsonb_build_object('ok', true, 'go', case when exists (select 1 from app.statement x where x.id = s.id) then '/staff/statements/' || s.id else '/staff/statements' end);
  elsif v_do = 'note' then
    perform app.staff_words_check(p ->> 'note');
    update app.statement set note = nullif(btrim(left(coalesce(p ->> 'note', ''), 500)), '') where id = s.id;
  elsif v_do in ('send', 'send_all') then
    with done as (update app.statement x set status = 'sent', sent_at = now(), sent_by = app.me() where x.status = 'draft' and case when v_do = 'send' then x.id = s.id else x.month = v_month end returning x.*)
      select count(*)::integer, coalesce(jsonb_agg(jsonb_build_object('code', 'lister_statement', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'id', d.id, 'month', to_char(d.month, 'FMMonth YYYY'), 'net_cents', d.net_cents, 'currency', d.currency))) filter (where a.deleted_at is null), '[]')
        into n, v_notices from done d join app.account a on a.id = d.account_id;
    if n = 0 then raise exception 'There is no draft for that month.' using errcode = 'P0001'; end if;
    update app.todo t set done_at = now() where t.kind = 'statements' and t.done_at is null and not exists (select 1 from app.statement x where x.status = 'draft');
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'statement.send', coalesce(s.id::text, to_char(v_month, 'YYYY-MM')), jsonb_build_object('count', n, 'amount_cents', s.net_cents));
    return jsonb_build_object('ok', true, 'count', n, 'notices', v_notices);
  else raise exception 'Choose what to do.' using errcode = 'P0001';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'statement.change', s.id::text, jsonb_build_object('do', v_do));
  return jsonb_build_object('ok', true);
end $$;
create function app.api_statements(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'month', s.month, 'currency', s.currency, 'net_cents', s.net_cents, 'sent_at', s.sent_at) order by s.month desc, s.currency), '[]') from app.statement s where s.account_id = app.uuid_of(p, 'account_id') and s.status = 'sent' $$;
create function app.api_statement(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select app.statement_json(s) from app.statement s where s.id = app.uuid_of(p, 'id') and s.account_id = app.uuid_of(p, 'account_id') and s.status = 'sent' $$;

-- ================================================================== expenses and subscriptions
insert into app.ledger_account (code, name, type, note) values
  ('2500', 'Owed to staff for expenses', 'liability', 'What a team member paid for us and has not got back yet'),
  ('5100', 'Software and subscriptions', 'expense', null), ('5110', 'Advertising', 'expense', null), ('5120', 'Office and supplies', 'expense', null), ('5130', 'Professional fees', 'expense', 'Accountant, lawyer, contractor'),
  ('5140', 'Travel and delivery', 'expense', null), ('5150', 'Bank charges', 'expense', null), ('5160', 'Insurance', 'expense', null), ('5190', 'Other costs', 'expense', null);
create table app.expense_plan (
  id           uuid primary key default gen_random_uuid(),
  vendor       text not null check (length(vendor) between 2 and 120),
  what         text not null check (length(what) between 2 and 200),
  account_code text not null references app.ledger_account (code),
  amount_cents bigint not null check (amount_cents between 1 and 10000000),
  tax_cents    bigint not null default 0 check (tax_cents >= 0 and tax_cents < amount_cents),
  every        text not null check (every in ('month', 'year')),
  next_on      date not null,
  staff_id     uuid references app.staff (id) on delete set null, -- who pays it; null: the business
  ended_at     timestamptz,
  created_by   uuid references app.staff (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index expense_plan_account on app.expense_plan (account_code);
create index expense_plan_staff on app.expense_plan (staff_id);
create index expense_plan_created_by on app.expense_plan (created_by);
create sequence app.expense_number start 1001;
create table app.expense (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique default 'EX-' || nextval('app.expense_number'),
  spent_on     date not null,
  vendor       text not null check (length(vendor) between 2 and 120),
  what         text not null check (length(what) between 2 and 200),
  account_code text not null references app.ledger_account (code),
  amount_cents bigint not null check (amount_cents between 1 and 10000000), -- with tax
  tax_cents    bigint not null default 0 check (tax_cents >= 0 and tax_cents < amount_cents),
  by_staff     boolean not null, -- a team member paid it and gets it back
  staff_id     uuid references app.staff (id) on delete set null,
  paid_back_on date,
  paid_back_by uuid references app.staff (id) on delete set null,
  receipt_key  text unique check (receipt_key ~ '^receipt/[0-9a-f]{32}/[0-9a-f]{32}\.(jpg|png|pdf)$'),
  receipt_type text check (receipt_type in ('image/jpeg', 'image/png', 'application/pdf')),
  plan_id      uuid references app.expense_plan (id) on delete set null,
  recorded_by  uuid references app.staff (id) on delete set null,
  void_why     text check (length(void_why) <= 300),
  voided_at    timestamptz,
  created_at   timestamptz not null default now(),
  check (by_staff or (staff_id is null and paid_back_on is null)),
  check ((receipt_key is null) = (receipt_type is null)),
  check ((voided_at is null) = (void_why is null))
);
create index expense_spent on app.expense (spent_on desc);
create index expense_account on app.expense (account_code);
create index expense_staff on app.expense (staff_id);
create index expense_paid_back_by on app.expense (paid_back_by);
create index expense_plan_id on app.expense (plan_id);
create index expense_recorded_by on app.expense (recorded_by);
alter table app.expense enable row level security;
alter table app.expense_plan enable row level security;
revoke all on app.expense, app.expense_plan from public, anon, authenticated, service_role;
revoke all on sequence app.expense_number from public, anon, authenticated, service_role;

create function app.d_expenses(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  if p ? 'file' then return (select jsonb_build_object('key', e.receipt_key, 'type', e.receipt_type) from app.expense e where e.id = app.uuid_of(p, 'file') and e.receipt_key is not null); end if;
  if p ? 'id' then
    return (select to_jsonb(e) - 'receipt_key' || jsonb_build_object('account', k.name, 'staff', s.name, 'has_receipt', e.receipt_key is not null, 'by', (select b.name from app.staff b where b.id = e.recorded_by), 'paid_back_by', (select b.name from app.staff b where b.id = e.paid_back_by))
      from app.expense e join app.ledger_account k on k.code = e.account_code left join app.staff s on s.id = e.staff_id where e.id = app.uuid_of(p, 'id'));
  end if;
  return jsonb_build_object('today', app.toronto_today(), 'accounts', (select jsonb_agg(jsonb_build_object('code', code, 'name', name) order by code) from app.ledger_account where active and code between '5100' and '5199'),
    'staff', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from app.staff where active),
    'month_cents', (select coalesce(sum(amount_cents), 0) from app.expense where voided_at is null and spent_on >= date_trunc('month', app.toronto_today())::date),
    'owed', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(s.name, 'A former team member'), 'cents', x.c) order by x.c desc), '[]') from (select staff_id, sum(amount_cents) c from app.expense where voided_at is null and by_staff and paid_back_on is null group by 1) x left join app.staff s on s.id = x.staff_id),
    'no_receipt', (select count(*) from app.expense where voided_at is null and receipt_key is null),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'vendor', l.vendor, 'what', l.what, 'account', k.name, 'amount_cents', l.amount_cents, 'every', l.every, 'next_on', l.next_on, 'staff', s.name, 'due', l.next_on <= app.toronto_today()) order by l.next_on, l.vendor), '[]')
      from app.expense_plan l join app.ledger_account k on k.code = l.account_code left join app.staff s on s.id = l.staff_id where l.ended_at is null),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'spent_on', e.spent_on, 'vendor', e.vendor, 'what', e.what, 'account', k.name, 'amount_cents', e.amount_cents, 'tax_cents', e.tax_cents, 'by_staff', e.by_staff, 'staff', s.name, 'paid_back_on', e.paid_back_on,
        'has_receipt', e.receipt_key is not null, 'voided', e.voided_at is not null) order by e.spent_on desc, e.created_at desc), '[]') from (select * from app.expense order by spent_on desc, created_at desc limit 500) e join app.ledger_account k on k.code = e.account_code left join app.staff s on s.id = e.staff_id));
end $$;

-- p.do: add, plan_add, plan_record, plan_end, paid_back, void
create function app.d_expense_do(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare e app.expense; l app.expense_plan; v_do text := coalesce(p ->> 'do', ''); v_cents bigint := app.cents_of(p ->> 'amount'); v_tax bigint := app.cents_of(p ->> 'tax'); v_day date; v_vendor text := btrim(left(coalesce(p ->> 'vendor', ''), 120)); v_what text := btrim(left(coalesce(p ->> 'what', ''), 200));
  v_code text := coalesce(p ->> 'account', ''); v_staff uuid := app.uuid_of(p, 'staff_id'); v_why text := btrim(left(coalesce(p ->> 'reason', ''), 300)); v_id uuid := app.uuid_of(p, 'id');
begin
  perform app.need_role('admin', 'finance');
  begin v_day := coalesce(nullif(p ->> 'day', '')::date, app.toronto_today()); exception when others then raise exception 'Enter the date as a day, like 2027-01-31.' using errcode = 'P0001'; end;
  if v_do = 'plan_record' then
    select * into l from app.expense_plan where id = v_id and ended_at is null for update;
    if l.id is null then raise exception 'That subscription has ended.' using errcode = 'P0001'; end if;
    v_vendor := l.vendor; v_what := l.what; v_code := l.account_code; v_staff := l.staff_id; if coalesce(p ->> 'day', '') = '' then v_day := least(l.next_on, app.toronto_today()); end if;
    -- another amount this time: the tax keeps its share of it
    v_tax := coalesce(v_tax, case when v_cents is null then l.tax_cents else round(v_cents * l.tax_cents / l.amount_cents::numeric) end); v_cents := coalesce(v_cents, l.amount_cents);
  end if;
  if v_do in ('add', 'plan_add', 'plan_record') then
    if length(v_vendor) < 2 then raise exception 'Write who was paid.' using errcode = 'P0001'; end if;
    if length(v_what) < 2 then raise exception 'Write what it was for.' using errcode = 'P0001'; end if;
    if coalesce(v_cents, 0) <= 0 then raise exception 'Enter the amount, with tax.' using errcode = 'P0001'; end if;
    v_tax := coalesce(v_tax, 0);
    if v_tax >= v_cents then raise exception 'The tax is a part of the amount, so it is less than it.' using errcode = 'P0001'; end if;
    if not exists (select 1 from app.ledger_account where code = v_code and active and code between '5100' and '5199') then raise exception 'Choose what kind of cost it is.' using errcode = 'P0001'; end if;
    if coalesce(p ->> 'staff_id', '') <> '' and v_do <> 'plan_record' and not exists (select 1 from app.staff where id = v_staff and active) then raise exception 'Choose who paid.' using errcode = 'P0001'; end if;
  end if;
  if v_do in ('add', 'plan_record') then
    if v_day > app.toronto_today() or v_day < app.toronto_today() - 730 then raise exception 'Enter the day it was paid: today or before.' using errcode = 'P0001'; end if;
    perform pg_advisory_xact_lock(hashtext('app.expense'));  -- the same one pressed twice at once: the second sees the first
    if coalesce(p ->> 'anyway', '') not in ('true', 'on') and exists (select 1 from app.expense x where x.voided_at is null and lower(x.vendor) = lower(v_vendor) and x.amount_cents = v_cents and x.spent_on = v_day) then
      raise exception 'The same amount for % on that day is there already. Is this another one? Tick "Record it anyway".', v_vendor using errcode = 'P0001'; end if;
    insert into app.expense (spent_on, vendor, what, account_code, amount_cents, tax_cents, by_staff, staff_id, plan_id, recorded_by) values (v_day, v_vendor, v_what, v_code, v_cents, v_tax, v_staff is not null, v_staff, l.id, app.me()) returning * into e;
    if l.id is not null then update app.expense_plan set next_on = (next_on + case every when 'year' then interval '1 year' else interval '1 month' end)::date where id = l.id; end if;
    perform app.ledger_post('expense:' || e.id, 'expense', e.spent_on, e.number, left(e.vendor || ': ' || e.what, 300), jsonb_build_array(jsonb_build_object('a', e.account_code, 'cents', e.amount_cents - e.tax_cents), jsonb_build_object('a', '1300', 'cents', e.tax_cents),
      jsonb_build_object('a', case when e.by_staff then '2500' else '1010' end, 'cents', -e.amount_cents)), app.me());
  elsif v_do = 'plan_add' then
    if v_day < app.toronto_today() - 62 or v_day > app.toronto_today() + 366 then raise exception 'Enter the day it is next paid.' using errcode = 'P0001'; end if;
    if coalesce(p ->> 'every', '') not in ('month', 'year') then raise exception 'Choose how often it is paid.' using errcode = 'P0001'; end if;
    insert into app.expense_plan (vendor, what, account_code, amount_cents, tax_cents, every, next_on, staff_id, created_by) values (v_vendor, v_what, v_code, v_cents, v_tax, p ->> 'every', v_day, v_staff, app.me()) returning * into l;
  elsif v_do = 'plan_end' then
    update app.expense_plan set ended_at = now() where id = v_id and ended_at is null returning * into l;
    if l.id is null then raise exception 'That subscription has ended.' using errcode = 'P0001'; end if;
  else
    select * into e from app.expense where id = v_id for update;
    if e.id is null or e.voided_at is not null then raise exception 'That expense was not found.' using errcode = 'P0001'; end if;
    if v_do = 'paid_back' then
      if not e.by_staff then raise exception 'The business paid this one, so nothing is paid back.' using errcode = 'P0001'; end if;
      if e.paid_back_on is not null then raise exception 'This is paid back already.' using errcode = 'P0001'; end if;
      if v_day > app.toronto_today() or v_day < e.spent_on then raise exception 'Enter the day it was paid back: today or before.' using errcode = 'P0001'; end if;
      -- nobody signs off their own money
      if e.staff_id = app.me() and not exists (select 1 from app.staff where id = app.me() and owner) then raise exception 'Another person in Finance marks your own expense as paid back.' using errcode = 'P0001'; end if;
      update app.expense set paid_back_on = v_day, paid_back_by = app.me() where id = e.id;
      perform app.ledger_post('expense_back:' || e.id, 'expense', v_day, e.number, 'Paid back to the team member: ' || e.vendor, jsonb_build_array(jsonb_build_object('a', '2500', 'cents', e.amount_cents), jsonb_build_object('a', '1010', 'cents', -e.amount_cents)), app.me());
    elsif v_do = 'void' then
      if length(v_why) < 5 then raise exception 'Say why it is taken off.' using errcode = 'P0001'; end if;
      if e.paid_back_on is not null then raise exception 'It is paid back already. Put it right in Accounting.' using errcode = 'P0001'; end if;
      update app.expense set voided_at = now(), void_why = v_why where id = e.id;
      perform app.ledger_post('expense_void:' || e.id, 'expense', app.toronto_today(), e.number, left('Taken off: ' || e.vendor || ', ' || v_why, 300), jsonb_build_array(jsonb_build_object('a', e.account_code, 'cents', e.tax_cents - e.amount_cents), jsonb_build_object('a', '1300', 'cents', -e.tax_cents),
        jsonb_build_object('a', case when e.by_staff then '2500' else '1010' end, 'cents', e.amount_cents)), app.me());
    else raise exception 'Choose what to do.' using errcode = 'P0001';
    end if;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'expense.' || v_do, coalesce(e.id, l.id)::text, jsonb_build_object('number', e.number, 'amount_cents', coalesce(e.amount_cents, l.amount_cents), 'reason', nullif(v_why, '')));
  return jsonb_build_object('ok', true, 'id', coalesce(e.id, l.id)) || case when v_do in ('add', 'plan_record') then jsonb_build_object('go', '/staff/expenses/' || e.id) else '{}'::jsonb end;
end $$;
-- the photo or PDF of the receipt: only the upload route calls it, after it read the type from the file itself
create function app.d_expense_receipt(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare e app.expense;
begin
  perform app.need_role('admin', 'finance');
  select * into e from app.expense where id = app.uuid_of(p, 'id') and voided_at is null for update;
  if e.id is null then raise exception 'That expense was not found.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'key', '') !~ ('^receipt/' || replace(e.id::text, '-', '') || '/[0-9a-f]{32}\.(jpg|png|pdf)$') then raise exception 'The file did not arrive. Try again.' using errcode = 'P0001'; end if;
  update app.expense set receipt_key = p ->> 'key', receipt_type = p ->> 'content_type' where id = e.id;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'expense.receipt', e.id::text, jsonb_build_object('number', e.number));
  return jsonb_build_object('ok', true, 'old_key', e.receipt_key);
end $$;
select pg_temp.patch_fn('app.upload_known(text)'::regprocedure, $o$    when 'catalog' then$o$, $n$    when 'receipt' then exists (select from app.expense where receipt_key = p_key)
    when 'catalog' then$n$);

-- ================================================================== every few minutes: what is late, and what is due once a month
create function app.api_tick_books(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; v_today date := app.toronto_today(); v_last date := (date_trunc('month', v_today) - interval '1 month')::date; v_day integer := extract(day from v_today); v_due integer; v_none integer; v_back bigint; v_n integer;
begin
  for r in update app.invoice i set overdue_told_at = now() where i.status = 'sent' and i.overdue_told_at is null and i.due_on < v_today returning i.* loop
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Invoice ' || r.number || ' of $' || app.dollars(r.total_cents) || ' to ' || coalesce(r.to_company, r.to_name) || ' is late: remind them', 2, 'payment', 'invoice_late', 'finance', '/staff/invoices/' || r.id, 'invoice:' || r.id) on conflict (subject) where done_at is null do nothing;
  end loop;
  insert into app.books_month (month) values (v_last) on conflict do nothing;
  if coalesce(app.setting_bool('statements_on'), false) and v_day >= coalesce(app.setting_int('statements_day'), 3) then
    update app.books_month set drafted_at = now() where month = v_last and drafted_at is null;
    if found then
      v_n := app.statement_draft_all(v_last, null);
      if v_n > 0 then insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check and send the lister statements for ' || to_char(v_last, 'FMMonth YYYY') || ': ' || v_n || case when v_n = 1 then ' draft' else ' drafts' end, 2, 'payment', 'statements', 'finance', '/staff/statements', 'statements:' || to_char(v_last, 'YYYY-MM')) on conflict (subject) where done_at is null do nothing; end if;
    end if;
  end if;
  if coalesce(app.setting_bool('expense_remind_on'), false) then
    update app.books_month set expenses_at = now() where month = v_last and expenses_at is null;
    if found then
      select count(*) into v_due from app.expense_plan where ended_at is null and next_on <= v_today;
      select count(*) filter (where receipt_key is null), coalesce(sum(amount_cents) filter (where by_staff and paid_back_on is null), 0) into v_none, v_back from app.expense where voided_at is null and spent_on < date_trunc('month', v_today)::date;
      -- quiet until the first expense or subscription is written down
      if exists (select 1 from app.expense_plan where ended_at is null) or exists (select 1 from app.expense where voided_at is null and spent_on >= v_last) then
        insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('Bring the expenses of ' || to_char(v_last, 'FMMonth') || ' up to date', 2, 'payment', 'expenses_month', 'finance', '/staff/expenses', 'expenses:' || to_char(v_last, 'YYYY-MM'),
          concat_ws(' ', case when v_due > 0 then 'Subscriptions to record: ' || v_due || '.' end, case when v_none > 0 then 'Receipts to add: ' || v_none || '.' end, case when v_back > 0 then 'To pay back to the team: $' || app.dollars(v_back) || '.' end, 'Compare the list with the bank account and add what is missing.')) on conflict (subject) where done_at is null do nothing;
      end if;
    end if;
  end if;
  return jsonb_build_object('notices', app.etransfer_chase());
end $$;

-- ================================================================== who may call what
insert into app.api_allow (name) values ('invoice_view'), ('invoice_begin'), ('statements'), ('statement'), ('tick_books');
insert into app.door_allow (call, name) values ('staff_do', 'payment_hand'), ('staff_read', 'invoices'), ('staff_do', 'invoice_do'), ('staff_read', 'statements'), ('staff_do', 'statement_do'), ('staff_read', 'expenses'), ('staff_do', 'expense_do'), ('staff_do', 'expense_receipt');
insert into app.door_area (name, area) values ('payment_hand', 'payments'), ('invoices', 'payments'), ('invoice_do', 'payments'), ('statements', 'payments'), ('statement_do', 'payments'), ('expenses', 'payments'), ('expense_do', 'payments'), ('expense_receipt', 'payments');
insert into app.door_role (name, roles) values ('payment_hand', '{finance}'), ('invoices', '{finance}'), ('invoice_do', '{finance}'), ('statements', '{finance}'), ('statement_do', '{finance}'), ('expenses', '{finance}'), ('expense_do', '{finance}'), ('expense_receipt', '{finance}');
insert into app.push_code (code, topic, urgent, why) values ('renter_etransfer_not_found', 'money', false, null), ('lister_statement', 'money', false, null), ('invoice_sent', null, false, 'an invoice goes to an email address, not to an account'), ('invoice_paid', null, false, 'an invoice goes to an email address, not to an account');
do $$
declare f regprocedure;
begin
  for f in select x.oid::regprocedure from pg_proc x where x.pronamespace = 'app'::regnamespace and x.proname in ('invoice_json', 'd_invoices', 'd_invoice_do', 'api_invoice_view', 'api_invoice_begin', 'invoice_paid', 'hand_one', 'd_payment_hand', 'etransfer_chase', 'hand_payout_paid', 'statement_items', 'statement_waiting', 'statement_draft',
      'statement_draft_all', 'statement_json', 'd_statements', 'd_statement_do', 'api_statements', 'api_statement', 'd_expenses', 'd_expense_do', 'd_expense_receipt', 'api_tick_books') loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
update app.schema_marker set version = 290, applied_at = now();
