-- Marketplace parity, part 13: one Trust and Safety risk panel per person (YORENT_PARITY row 28; covered by Whole
-- person on the lead, Person signals timeline and Risk-style flags) with a fraud removal, and the rates and fees admin
-- (row 29; Rates and fees admin functions): the default fees and minimums, tax rules, a fee preview and the history of
-- every fee change, on the Fees page. Ajar never runs a rental: removing a fraud account suspends the person, takes
-- their listings down and cancels their unpaid requests; paid rentals go to Support and Finance as a to do.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('risk_new_days', '7', 'Risk panel: an account younger than this many days is flagged as new', 'approval', false),
  ('risk_queue_days', '90', 'Risk panel: the queue looks at accounts active in this many days', 'approval', false),
  ('renter_fee_min_cents', '0', 'Smallest renter service fee on one rental (cents)', 'fees', false);

alter table app.account add column fraud_at timestamptz, add column fraud_by uuid references app.staff (id) on delete set null;
create index account_fraud_by on app.account (fraud_by);

-- the smallest renter fee joins the quote, like the smallest commission
select pg_temp.patch_fn('app.quote(app.listing,date,date,integer,numeric,integer)'::regprocedure,
  $o$v_fee := round(v_sub * app.renter_fee_bps_for(l.account_id, l.category_id) / 10000.0)::integer;$o$,
  $n$v_fee := round(v_sub * app.renter_fee_bps_for(l.account_id, l.category_id) / 10000.0)::integer;
  if v_sub > 0 then v_fee := greatest(v_fee, app.from_base(coalesce(app.setting_int('renter_fee_min_cents'), 0), app.listing_currency(l))::integer); end if;$n$);

-- ------------------------------------------------------------------ the risk panel
-- Every signal about one person in one read: ID state, payments and card failures, disputes, claims, cancellations,
-- late returns, ratings, duplicate listings, plus flags with a level (1 watch, 2 look now, 3 act) and a timeline.
create function app.account_risk(p_account uuid) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare a app.account; v jsonb; f jsonb := '[]'::jsonb; v_age integer; v_id record; v_pay record; v_disp integer; v_claims integer; v_cxl integer; v_late integer; v_rate record; v_dup integer; v_susp integer;
begin
  select * into a from app.account where id = p_account;
  if a.id is null then return null; end if;
  v_age := floor(extract(epoch from now() - a.created_at) / 86400)::integer;
  select status, valid_until, reason into v_id from app.id_check where account_id = a.id order by created_at desc limit 1;
  select count(*) filter (where status = 'succeeded') as ok, count(*) filter (where status = 'failed') as failed, coalesce(sum(captured_cents) filter (where status = 'succeeded'), 0) as paid_cents,
         coalesce(sum(refunded_cents), 0) as refunded_cents into v_pay from app.payment where party_id = a.id;
  select count(*) into v_disp from app.payment_dispute d join app.payment y on y.id = d.payment_id where y.party_id = a.id;
  select count(*) into v_claims from app.claim c join app.rent_request q on q.id = c.request_id where q.renter_id = a.id;
  select count(*) into v_cxl from app.rent_request q where q.status = 'cancelled' and ((q.renter_id = a.id and q.cancelled_by = 'renter') or (q.lister_id = a.id and q.cancelled_by = 'lister'));
  select count(*) into v_late from app.rent_request q where q.renter_id = a.id and q.late_first_at is not null;
  select count(*) as n, round(avg(rating), 1) as avg into v_rate from app.renter_review where renter_id = a.id and status <> 'hidden';
  select count(*) into v_dup from app.listing l where l.account_id = a.id and l.status in ('published', 'paused', 'pending')
    and exists (select 1 from app.listing o where o.account_id <> a.id and o.status in ('published', 'paused', 'pending') and lower(btrim(o.title)) = lower(btrim(l.title)) and o.price_day_cents is not distinct from l.price_day_cents);
  select count(*) into v_susp from app.audit_log where subject = a.id::text and action in ('account.suspend', 'account.fraud');
  if v_age < app.setting_int('risk_new_days') and exists (select 1 from app.rent_request where renter_id = a.id) then f := f || jsonb_build_array(jsonb_build_object('code', 'new', 'level', 1, 'text', 'New account that is already renting')); end if;
  if a.email_verified_at is null then f := f || jsonb_build_array(jsonb_build_object('code', 'email', 'level', 1, 'text', 'Email not confirmed')); end if;
  if v_id.status = 'rejected' then f := f || jsonb_build_array(jsonb_build_object('code', 'id_rejected', 'level', 2, 'text', 'Last ID check turned down: ' || coalesce(v_id.reason, 'no reason given'))); end if;
  if v_pay.failed >= 3 then f := f || jsonb_build_array(jsonb_build_object('code', 'card_fails', 'level', 2, 'text', v_pay.failed || ' failed card payments')); end if;
  if v_disp > 0 then f := f || jsonb_build_array(jsonb_build_object('code', 'disputes', 'level', case when v_disp > 1 then 3 else 2 end, 'text', v_disp || case when v_disp = 1 then ' card dispute' else ' card disputes' end)); end if;
  if v_claims >= 2 then f := f || jsonb_build_array(jsonb_build_object('code', 'claims', 'level', 2, 'text', v_claims || ' damage claims as a renter')); end if;
  if v_cxl >= 3 then f := f || jsonb_build_array(jsonb_build_object('code', 'cancels', 'level', 1, 'text', v_cxl || ' rentals they cancelled')); end if;
  if v_late >= 2 then f := f || jsonb_build_array(jsonb_build_object('code', 'late', 'level', 1, 'text', v_late || ' late returns')); end if;
  if v_rate.n >= 2 and v_rate.avg < 3 then f := f || jsonb_build_array(jsonb_build_object('code', 'rating', 'level', 2, 'text', 'Listers rate them ' || v_rate.avg || ' of 5')); end if;
  if v_dup > 0 then f := f || jsonb_build_array(jsonb_build_object('code', 'duplicates', 'level', 2, 'text', v_dup || case when v_dup = 1 then ' listing copies' else ' listings copy' end || ' another lister''s title and price')); end if;
  if v_susp > 0 and a.suspended_at is null then f := f || jsonb_build_array(jsonb_build_object('code', 'was_suspended', 'level', 1, 'text', 'Suspended before')); end if;
  return jsonb_build_object('score', coalesce((select sum((x ->> 'level')::integer) from jsonb_array_elements(f) x), 0), 'flags', f, 'age_days', v_age, 'fraud_at', a.fraud_at,
    'id', case when v_id.status is not null then jsonb_build_object('status', v_id.status, 'valid_until', v_id.valid_until) end,
    'payments', jsonb_build_object('paid', v_pay.ok, 'failed', v_pay.failed, 'paid_cents', v_pay.paid_cents, 'refunded_cents', v_pay.refunded_cents),
    'disputes', v_disp, 'claims', v_claims, 'cancelled', v_cxl, 'late', v_late, 'rating', jsonb_build_object('count', v_rate.n, 'average', v_rate.avg), 'duplicates', v_dup,
    'timeline', (select coalesce(jsonb_agg(t order by t ->> 'at' desc), '[]'::jsonb) from (select x as t from (
        select jsonb_build_object('at', a.created_at, 'what', 'Joined') as x
        union all select jsonb_build_object('at', a.email_verified_at, 'what', 'Confirmed their email') where a.email_verified_at is not null
        union all select jsonb_build_object('at', coalesce(c.reviewed_at, c.submitted_at, c.created_at), 'what', 'ID check ' || c.status) from app.id_check c where c.account_id = a.id
        union all select jsonb_build_object('at', q.created_at, 'what', case when q.renter_id = a.id then 'Asked to rent ' else 'Got a request for ' end || l.title || ' (' || q.number || ', now ' || q.status || ')', 'url', '/staff/requests/' || q.id)
          from app.rent_request q join app.listing l on l.id = q.listing_id where a.id in (q.renter_id, q.lister_id)
        union all select jsonb_build_object('at', y.created_at, 'what', 'Card payment ' || y.status || ' (' || trim(to_char(y.amount_cents / 100.0, 'FM999999990.00')) || ' ' || y.currency || ')') from app.payment y where y.party_id = a.id
        union all select jsonb_build_object('at', d.updated_at, 'what', 'Card dispute ' || d.status) from app.payment_dispute d join app.payment y on y.id = d.payment_id where y.party_id = a.id
        union all select jsonb_build_object('at', c.created_at, 'what', 'Claim ' || c.status, 'url', '/staff/claims') from app.claim c join app.rent_request q on q.id = c.request_id where a.id in (q.renter_id, q.lister_id)
        union all select jsonb_build_object('at', g.at, 'what', case g.action when 'account.fraud' then 'Removed as fraud' when 'account.suspend' then 'Suspended' else 'Suspension lifted' end) from app.audit_log g where g.subject = a.id::text and g.action in ('account.suspend', 'account.unsuspend', 'account.fraud')
      ) u order by x ->> 'at' desc limit 60) s));
end $$;

create function app.d_account_risk(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin perform app.need_role('admin', 'trust_safety', 'support'); return app.account_risk(app.uuid_of(p, 'id')); end $$;

-- the queue: active people with the most flags first
create function app.d_risk_queue(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'trust_safety', 'support');
  return (select coalesce(jsonb_agg(r order by (r ->> 'score')::integer desc, r ->> 'name'), '[]'::jsonb) from (
    select jsonb_build_object('id', a.id, 'name', a.name, 'suspended', a.suspended_at is not null, 'score', (k ->> 'score')::integer, 'flags', k -> 'flags') as r
    from app.account a, lateral (select app.account_risk(a.id) as k) z
    where a.fraud_at is null and (a.created_at > now() - make_interval(days => app.setting_int('risk_queue_days'))
      or exists (select 1 from app.rent_request q where a.id in (q.renter_id, q.lister_id) and q.updated_at > now() - make_interval(days => app.setting_int('risk_queue_days'))))
      and (k ->> 'score')::integer > 0
    order by (k ->> 'score')::integer desc limit 100) t);
end $$;

-- Remove a fraud account: suspend and sign out, take every listing down, cancel requests not yet paid, and hand any
-- paid rental to Support and Finance (Ajar does not run the rental; the lister and renter are told by staff).
create function app.d_account_fraud(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid := app.uuid_of(p, 'id'); v_reason text := btrim(coalesce(p ->> 'reason', '')); v_listings integer; v_cancelled integer; v_paid integer; l app.listing;
begin
  perform app.need_role('admin', 'trust_safety');
  if length(v_reason) < 3 then raise exception 'Say why this account is removed.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.account where id = v_id and fraud_at is not null) then raise exception 'This account was already removed.' using errcode = 'P0001'; end if;
  perform app.account_suspend(v_id, 'Removed as fraud: ' || v_reason, true);
  update app.account set fraud_at = now(), fraud_by = app.me() where id = v_id;
  v_listings := 0;
  for l in update app.listing set status = 'archived' where account_id = v_id and status <> 'archived' returning * loop
    v_listings := v_listings + 1;
    if l.slug is not null then perform app.listing_touch_public(l); end if;
  end loop;
  update app.rent_request set status = 'cancelled', cancelled_at = now(), cancelled_by = 'staff', cancel_reason = 'Account removed by Trust and Safety'
    where v_id in (renter_id, lister_id) and status in ('new', 'needs_info', 'offered', 'accepted') and paid_at is null;
  get diagnostics v_cancelled = row_count;
  select count(*) into v_paid from app.rent_request where v_id in (renter_id, lister_id) and status in ('accepted', 'confirmed', 'active', 'returned') and paid_at is not null;
  if v_paid > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject)
      values ('Fraud account has ' || v_paid || ' paid ' || case when v_paid = 1 then 'rental' else 'rentals' end || ': tell the other side and decide refunds', 1, 'risk', 'account', 'finance', '/staff/accounts/' || v_id, 'fraud:' || v_id);
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'account.fraud', v_id::text, jsonb_build_object('reason', v_reason, 'listings', v_listings, 'cancelled', v_cancelled, 'paid_open', v_paid));
  perform app.live_bump(array['requests', 'listings']);
  return jsonb_build_object('ok', true, 'listings', v_listings, 'cancelled', v_cancelled, 'paid_open', v_paid);
end $$;

-- suspensions join the audit log, so the timeline shows them
select pg_temp.patch_fn('app.d_account_suspend(jsonb)'::regprocedure, $o$coalesce((p ->> 'on')::boolean, true)); return$o$,
  $n$coalesce((p ->> 'on')::boolean, true));
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, case when coalesce((p ->> 'on')::boolean, true) then 'account.suspend' else 'account.unsuspend' end, app.uuid_of(p, 'id')::text, jsonb_build_object('reason', p ->> 'reason'));
  return$n$);

-- ------------------------------------------------------------------ rates and fees admin
select pg_temp.patch_fn('app.d_rental_rules(jsonb)'::regprocedure, $o$'commission_min_cents', app.setting_int('commission_min_cents'),$o$,
  $n$'commission_min_cents', app.setting_int('commission_min_cents'), 'renter_fee_min_cents', app.setting_int('renter_fee_min_cents'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('at', g.at, 'action', g.action, 'subject', g.subject, 'detail', g.detail, 'by', coalesce(s.name, g.actor)) order by g.at desc), '[]'::jsonb)
      from (select * from app.audit_log where action like 'fees.%' order by at desc limit 30) g left join app.staff s on s.id::text = g.actor),$n$);

create function app.d_fees_default_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_r numeric := nullif(btrim(coalesce(p ->> 'renter_percent', '')), '')::numeric; v_l numeric := nullif(btrim(coalesce(p ->> 'lister_percent', '')), '')::numeric;
  v_rm integer := app.cents_of(p ->> 'renter_min'); v_lm integer := app.cents_of(p ->> 'lister_min');
begin
  perform app.need_role('admin', 'finance');
  if (v_r is not null and (v_r < 0 or v_r > 50 or v_r <> round(v_r))) or (v_l is not null and (v_l < 0 or v_l > 50 or v_l <> round(v_l))) then raise exception 'Use a whole percent from 0 to 50.' using errcode = 'P0001'; end if;
  if coalesce(v_rm, 0) > 100000 or coalesce(v_lm, 0) > 100000 then raise exception 'Keep the minimums at 1,000 or less.' using errcode = 'P0001'; end if;
  if v_r is not null then update app.setting set value = to_jsonb(v_r::integer) where key = 'renter_fee_percent'; end if;
  if v_l is not null then update app.setting set value = to_jsonb(v_l::integer) where key = 'lister_commission_percent'; end if;
  if p ? 'renter_min' then update app.setting set value = to_jsonb(coalesce(v_rm, 0)) where key = 'renter_fee_min_cents'; end if;
  if p ? 'lister_min' then update app.setting set value = to_jsonb(coalesce(v_lm, 0)) where key = 'commission_min_cents'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fees.default', 'settings', jsonb_strip_nulls(jsonb_build_object('renter_percent', v_r, 'lister_percent', v_l, 'renter_min_cents', v_rm, 'lister_min_cents', v_lm)));
  perform app.live_bump(array['listings']);
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Use a whole percent from 0 to 50 and amounts like 2.50.' using errcode = 'P0001';
end $$;

create function app.d_tax_rule_set(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_bps integer := round(nullif(btrim(coalesce(p ->> 'percent', '')), '')::numeric * 100)::integer;
begin
  perform app.need_role('admin', 'finance');
  if v_bps is null or v_bps not between 0 and 3000 then raise exception 'Use a tax rate from 0 to 30 percent.' using errcode = 'P0001'; end if;
  update app.tax_rule set bps = v_bps, active = coalesce((p ->> 'active')::boolean, active) where id = p ->> 'id';
  if not found then raise exception 'That tax rule was not found.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'fees.tax', p ->> 'id', jsonb_build_object('bps', v_bps, 'active', (p ->> 'active')::boolean));
  return jsonb_build_object('ok', true);
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'Use a tax rate from 0 to 30 percent.' using errcode = 'P0001';
end $$;

-- what one rental pays on both sides for a category (and a lister, if given): the numbers staff read to a caller
create function app.d_fee_preview(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare v_sub integer := app.cents_of(p ->> 'amount'); v_acct uuid; v_cat text := nullif(p ->> 'category', ''); v_rb integer; v_lb integer; v_fee integer; v_com integer; v_tax integer := 0; r record;
begin
  perform app.need_role('admin', 'finance', 'support', 'trust_safety', 'marketing');
  if v_sub is null or v_sub <= 0 then raise exception 'Write a rental price like 120.' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p ->> 'email', '')), '') is not null then
    select id into v_acct from app.account where email = lower(btrim(p ->> 'email'));
    if v_acct is null then raise exception 'No member has that email.' using errcode = 'P0001'; end if;
  end if;
  v_rb := app.renter_fee_bps_for(v_acct, v_cat); v_lb := app.commission_bps_for(v_acct, v_cat);
  v_fee := greatest(round(v_sub * v_rb / 10000.0)::integer, coalesce(app.setting_int('renter_fee_min_cents'), 0));
  v_com := least(v_sub, greatest(round(v_sub * v_lb / 10000.0)::integer, coalesce(app.setting_int('commission_min_cents'), 0)));
  for r in select * from app.tax_rule where active loop
    v_tax := v_tax + round((case r.applies_to when 'fee' then v_fee when 'rental' then v_sub else v_sub + v_fee end) * r.bps / 10000.0)::integer;
  end loop;
  return jsonb_build_object('subtotal_cents', v_sub, 'renter_fee_bps', v_rb, 'renter_fee_cents', v_fee, 'tax_cents', v_tax, 'renter_pays_cents', v_sub + v_fee + v_tax,
    'commission_bps', v_lb, 'commission_cents', v_com, 'lister_keeps_cents', v_sub - v_com, 'ajar_earns_cents', v_fee + v_com);
exception when invalid_text_representation then raise exception 'Write a rental price like 120.' using errcode = 'P0001';
end $$;

insert into app.door_allow (call, name) values ('staff_read', 'account_risk'), ('staff_read', 'risk_queue'), ('staff_do', 'account_fraud'), ('staff_do', 'fees_default_set'), ('staff_do', 'tax_rule_set'), ('staff_read', 'fee_preview');
insert into app.door_area (name, area) values ('account_risk', 'users'), ('risk_queue', 'users'), ('account_fraud', 'users'), ('fees_default_set', 'payments'), ('tax_rule_set', 'payments'), ('fee_preview', 'payments');
select app.posture(array[]::text[]);
update app.schema_marker set version = 66, applied_at = now();
