-- Marketplace parity, part 7: invoices, refunds and payouts pushed to the accounting system (YP-39). A new build of
-- YORENT_PARITY; written here (no source row covers it), see docs/changes. The keys live in the server's environment
-- only; the database keeps the connection's state and a queue of what was pushed, with tries and errors.

insert into app.setting (key, value, label, grp, is_public) values
  ('acct_auto', 'true', 'Accounting: push paid rentals, sales, refunds and sent payouts to the connected books every few minutes', 'payments', false),
  ('acct_max_tries', '5', 'Accounting: tries before a push stops and Finance is told', 'payments', false);

-- one row: which books are connected, since when (only money from that moment on is pushed) and how it went last
create table app.acct_link (
  id            boolean primary key default true check (id),
  provider      text not null check (provider in ('xero', 'quickbooks')),
  status        text not null default 'connected' check (status in ('connected', 'paused', 'disconnected')),
  org_name      text check (length(org_name) <= 200),
  connected_at  timestamptz not null default now(),
  connected_by  uuid references app.staff (id) on delete set null,
  last_push_at  timestamptz,
  last_error    text check (length(last_error) <= 500),
  updated_at    timestamptz not null default now()
);
create index acct_link_staff on app.acct_link (connected_by);

create table app.acct_push (
  id           bigint generated always as identity primary key,
  kind         text not null check (kind in ('invoice', 'sale', 'refund', 'payout')),
  source_id    text not null check (length(source_id) between 1 and 80),
  ref          text not null check (length(ref) between 1 and 80),
  amount_cents bigint not null,
  currency     text not null check (currency ~ '^[A-Z]{3}$'),
  status       text not null default 'waiting' check (status in ('waiting', 'sent', 'failed', 'skipped')),
  tries        integer not null default 0 check (tries >= 0),
  next_at      timestamptz not null default now(),
  external_id  text check (length(external_id) <= 200),
  error        text check (length(error) <= 500),
  created_at   timestamptz not null default now(),
  sent_at      timestamptz,
  unique (kind, source_id)
);
create index acct_push_due on app.acct_push (next_at) where status = 'waiting';

-- what each push carries, built from the record as it is now (a rental's price can change before it is paid, not after)
create function app.acct_payload(p_kind text, p_source text) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  if p_kind = 'invoice' then
    select jsonb_build_object('kind', 'invoice', 'ref', q.number, 'date', (q.paid_at at time zone 'America/Toronto')::date, 'currency', upper(q.currency),
      'contact', jsonb_build_object('name', a.name, 'email', a.email),
      'lines', jsonb_build_array(jsonb_build_object('text', 'Rental: ' || l.title || ' (' || to_char(q.start_date, 'FMMonth FMDD') || ' to ' || to_char(q.end_date, 'FMMonth FMDD') || ')', 'cents', q.total_cents - coalesce(q.renter_fee_cents, 0) - coalesce(q.tax_cents, 0)))
        || case when coalesce(q.renter_fee_cents, 0) > 0 then jsonb_build_array(jsonb_build_object('text', 'Service fee', 'cents', q.renter_fee_cents)) else '[]'::jsonb end,
      'tax_cents', coalesce(q.tax_cents, 0), 'total_cents', q.total_cents, 'commission_cents', q.commission_cents)
      into v from app.rent_request q join app.account a on a.id = q.renter_id join app.listing l on l.id = q.listing_id where q.id::text = p_source;
  elsif p_kind = 'sale' then
    select jsonb_build_object('kind', 'sale', 'ref', s.number, 'date', (s.paid_at at time zone 'America/Toronto')::date, 'currency', upper(s.currency),
      'contact', jsonb_build_object('name', a.name, 'email', a.email),
      'lines', jsonb_build_array(jsonb_build_object('text', 'Sale: ' || s.title || case when s.qty > 1 then ' x ' || s.qty else '' end, 'cents', s.subtotal_cents))
        || case when s.fee_cents > 0 then jsonb_build_array(jsonb_build_object('text', 'Service fee', 'cents', s.fee_cents)) else '[]'::jsonb end,
      'tax_cents', s.tax_cents, 'total_cents', s.total_cents, 'commission_cents', s.commission_cents)
      into v from app.sale_order s join app.account a on a.id = s.buyer_id where s.id::text = p_source;
  elsif p_kind = 'refund' then
    select jsonb_build_object('kind', 'refund', 'ref', 'R-' || coalesce(q.number, s.number) || '-' || x.id, 'of', coalesce(q.number, s.number), 'date', (coalesce(x.decided_at, x.created_at) at time zone 'America/Toronto')::date,
      'currency', upper(coalesce(q.currency, s.currency)), 'contact', jsonb_build_object('name', a.name, 'email', a.email),
      'lines', jsonb_build_array(jsonb_build_object('text', 'Refund for ' || coalesce(q.number, s.number), 'cents', x.amount_cents)), 'tax_cents', 0, 'total_cents', x.amount_cents)
      into v from app.refund_ask x left join app.rent_request q on q.id = x.request_id left join app.sale_order s on s.id = x.sale_order_id
      join app.account a on a.id = coalesce(q.renter_id, s.buyer_id) where x.id::text = p_source;
  elsif p_kind = 'payout' then
    select jsonb_build_object('kind', 'payout', 'ref', 'PO-' || left(replace(p.id::text, '-', ''), 10), 'date', (coalesce(p.sent_at, p.updated_at) at time zone 'America/Toronto')::date, 'currency', upper(p.currency),
      'contact', jsonb_build_object('name', a.name, 'email', a.email), 'lines', jsonb_build_array(jsonb_build_object('text', 'Payout to lister: ' || p.reference, 'cents', p.amount_cents - p.reversed_cents)),
      'tax_cents', 0, 'total_cents', p.amount_cents - p.reversed_cents)
      into v from app.payout p join app.account a on a.id = p.party_id where p.id::text = p_source;
  end if;
  return v;
end $$;

-- the tick: queue what was paid, refunded or sent since the books were connected, then hand over the next batch
create function app.api_acct_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.acct_link; v_rows jsonb;
begin
  select * into k from app.acct_link;
  if k.provider is null or k.status <> 'connected' or not app.setting_bool('acct_auto') then return jsonb_build_object('provider', k.provider, 'rows', '[]'::jsonb); end if;
  insert into app.acct_push (kind, source_id, ref, amount_cents, currency)
    select 'invoice', q.id::text, q.number, q.total_cents, upper(q.currency) from app.rent_request q where q.paid_at >= k.connected_at and q.total_cents > 0
    union all select 'sale', s.id::text, s.number, s.total_cents, upper(s.currency) from app.sale_order s where s.paid_at >= k.connected_at
    union all select 'refund', x.id::text, coalesce(q.number, s.number), x.amount_cents, upper(coalesce(q.currency, s.currency)) from app.refund_ask x
      left join app.rent_request q on q.id = x.request_id left join app.sale_order s on s.id = x.sale_order_id where x.status = 'done' and coalesce(x.decided_at, x.created_at) >= k.connected_at and coalesce(q.number, s.number) is not null
    union all select 'payout', p.id::text, 'PO-' || left(replace(p.id::text, '-', ''), 10), p.amount_cents - p.reversed_cents, upper(p.currency) from app.payout p where p.status = 'sent' and coalesce(p.sent_at, p.updated_at) >= k.connected_at
    on conflict (kind, source_id) do nothing;
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'payload', app.acct_payload(d.kind, d.source_id)) order by d.id), '[]'::jsonb) into v_rows
    from (select id, kind, source_id from app.acct_push where status = 'waiting' and next_at <= now() order by id limit greatest(least(coalesce((p ->> 'limit')::integer, 20), 50), 1) for update skip locked) d;
  return jsonb_build_object('provider', k.provider, 'rows', v_rows);
end $$;

-- each push's outcome; a push that keeps failing stops after acct_max_tries and Finance gets a to do, an alert and an email
create function app.api_acct_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb; x app.acct_push; v_max integer := greatest(coalesce(app.setting_int('acct_max_tries'), 5), 1); v_notices jsonb := '[]'; v_sent integer := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p -> 'results', '[]'::jsonb)) loop
    select * into x from app.acct_push where id = (r ->> 'id')::bigint and status = 'waiting' for update;
    continue when x.id is null;
    if r ->> 'status' = 'sent' then
      update app.acct_push set status = 'sent', tries = tries + 1, sent_at = now(), external_id = left(r ->> 'external_id', 200), error = null where id = x.id;
      v_sent := v_sent + 1;
    elsif x.tries + 1 >= v_max then
      update app.acct_push set status = 'failed', tries = tries + 1, error = left(coalesce(r ->> 'error', 'The books refused it.'), 500) where id = x.id;
      insert into app.todo (title, priority, source, kind, role, url, subject) values ('Push ' || x.ref || ' to the books by hand or retry it', 2, 'system', 'acct_failed', 'finance', '/staff/accounting', 'acct:' || x.id)
        on conflict (subject) where done_at is null do nothing;
      insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'acct_failed', 'normal', x.ref || ' did not reach the books', left(coalesce(r ->> 'error', ''), 200), '/staff/accounting', 'payments'
        from app.staff s where s.active and s.role in ('admin', 'finance');
      v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'staff_acct_failed', 'to', app.staff_emails('admin', 'finance'),
        'data', jsonb_build_object('ref', x.ref, 'kind', x.kind, 'tries', x.tries + 1, 'error', left(coalesce(r ->> 'error', ''), 300))));
    else
      update app.acct_push set tries = tries + 1, error = left(coalesce(r ->> 'error', 'The books refused it.'), 500), next_at = now() + make_interval(mins => 5 * power(2, x.tries)::integer) where id = x.id;
    end if;
  end loop;
  update app.acct_link set last_push_at = case when v_sent > 0 then now() else last_push_at end,
    last_error = (select error from app.acct_push where error is not null and status <> 'sent' order by id desc limit 1), updated_at = now();
  return jsonb_build_object('sent', v_sent, 'notices', v_notices);
end $$;

-- staff: the connection, the queue and the failures. Admin connects, pauses or disconnects; Finance or Admin retries or skips.
create function app.d_accounting(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('link', (select jsonb_build_object('provider', provider, 'status', status, 'org_name', org_name, 'connected_at', connected_at, 'last_push_at', last_push_at, 'last_error', last_error,
      'by', (select name from app.staff where id = connected_by)) from app.acct_link),
    'auto', app.setting_bool('acct_auto'),
    'counts', (select jsonb_object_agg(status, n) from (select status, count(*) n from app.acct_push group by status) c),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'ref', ref, 'amount_cents', amount_cents, 'currency', currency, 'status', status, 'tries', tries, 'error', error, 'external_id', external_id, 'at', coalesce(sent_at, created_at)) order by (status = 'failed') desc, id desc), '[]'::jsonb)
      from (select * from app.acct_push where coalesce(p ->> 'status', '') = '' or status = p ->> 'status' order by (status = 'failed') desc, id desc limit 200) r)) $$;

create function app.d_acct_connect(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_prov text := lower(btrim(coalesce(p ->> 'provider', ''))); v_act text := coalesce(p ->> 'action', 'connect'); k app.acct_link;
begin
  perform app.need_role('admin');
  select * into k from app.acct_link;
  if v_act = 'connect' then
    if v_prov not in ('xero', 'quickbooks') then raise exception 'Choose Xero or QuickBooks.' using errcode = 'P0001'; end if;
    insert into app.acct_link (provider, status, org_name, connected_at, connected_by) values (v_prov, 'connected', nullif(left(btrim(coalesce(p ->> 'org_name', '')), 200), ''), now(), app.me())
      on conflict (id) do update set provider = excluded.provider, status = 'connected', org_name = excluded.org_name, connected_by = excluded.connected_by, last_error = null, updated_at = now(),
        connected_at = case when app.acct_link.status = 'disconnected' or app.acct_link.provider <> excluded.provider then now() else app.acct_link.connected_at end;
  elsif v_act in ('pause', 'resume', 'disconnect') then
    if k.provider is null then raise exception 'No books are connected yet.' using errcode = 'P0001'; end if;
    update app.acct_link set status = case v_act when 'pause' then 'paused' when 'resume' then 'connected' else 'disconnected' end, updated_at = now();
  else raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'accounting.' || v_act, coalesce(nullif(v_prov, ''), k.provider), '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;

create function app.d_acct_retry(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.acct_push;
begin
  perform app.need_role('admin', 'finance');
  select * into x from app.acct_push where id = (p ->> 'id')::bigint for update;
  if x.id is null or x.status not in ('failed', 'waiting') then raise exception 'This push is already done.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'skip' then update app.acct_push set status = 'skipped', error = 'Skipped by our team (entered by hand)' where id = x.id;
  else update app.acct_push set status = 'waiting', tries = 0, next_at = now(), error = null where id = x.id; end if;
  update app.todo set done_at = now() where subject = 'acct:' || x.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'accounting.' || coalesce(p ->> 'action', 'retry'), x.ref, '{}'::jsonb);
  return jsonb_build_object('ok', true);
exception when invalid_text_representation then raise exception 'Choose a push from the list.' using errcode = 'P0001';
end $$;

insert into app.api_allow (name) values ('acct_due'), ('acct_result');
insert into app.door_allow (call, name) values ('staff_read', 'accounting'), ('admin_do', 'acct_connect'), ('staff_do', 'acct_retry');
insert into app.door_area (name, area) values ('accounting', 'payments'), ('acct_connect', 'payments'), ('acct_retry', 'payments');
select app.posture(array['acct_link', 'acct_push']);
update app.schema_marker set version = 53, applied_at = now();
