-- 0078 the hub's admin bridge (kit internal/bridge.ts and sql/hub-bridge.sql.tmpl): approvals, the door catalogue and
-- door calls for the Almash hub, as the signed-in staff member through this business's own door and role rules.
-- EJAR feeds: social posts, listings for review, lister profiles and catalogue requests (decided in the hub); ID checks, refunds, claims and business accounts (listed; decided here).


create table app.hub_door_allow (
  call  text not null check (call in ('staff_read', 'staff_do', 'ops_read', 'ops_do', 'admin_read', 'admin_do')),
  name  text not null check (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  area  text not null check (area ~ '^[a-z][a-z_]{1,30}$'),
  label text not null check (length(label) between 2 and 80),
  path  text check (path ~ '^/[a-z0-9/_-]*$'),
  primary key (call, name)
);
alter table app.hub_door_allow enable row level security;
revoke all on app.hub_door_allow from public, anon, authenticated;

-- one door call for the hub: on the list, as the staff member, second step passed at the hub (the actor token is only
-- issued to a session with it)
create function app._hub_door(p_staff uuid, p_call text, p_name text, p jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  if not exists (select 1 from app.hub_door_allow a where a.call = p_call and a.name = p_name) then
    raise exception 'The hub cannot do that here. Open it in this business''s portal.' using errcode = '42883';
  end if;
  return coalesce(app.door(p_staff, 'aal2', p_call, p_name, (coalesce(p, '{}'::jsonb) - '_via') || jsonb_build_object('_via', 'hub')), 'null'::jsonb);
end $$;

create function app.hub_door(p_staff uuid, p_call text, p_name text, p jsonb, p_request text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v jsonb; v_audit bigint;
begin
  v := app._hub_door(p_staff, p_call, p_name, p);
  if p_call like '%\_do' then
    insert into app.audit_log (actor, action, subject, detail)
    values (p_staff::text, 'hub_door', p_name, jsonb_build_object('via', 'hub', 'call', p_call, 'request_id', left(p_request, 80), 'target', left(p ->> 'id', 80)))
    returning id into v_audit;
  end if;
  return jsonb_build_object('result', v, 'audit_id', v_audit);
end $$;

create function app.hub_catalog() returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('call', a.call, 'name', a.name, 'area', a.area, 'label', a.label, 'path', a.path) order by a.area, a.label), '[]'::jsonb)
    from app.hub_door_allow a $$;

-- The audit row of a decision made from the hub, and its id for the hub's own audit row.
create function app._hub_decided(p_staff uuid, p_id text, p_approve boolean, p_reason text, p_request text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v bigint;
begin
  insert into app.audit_log (actor, action, subject, detail)
  values (p_staff::text, case when p_approve then 'hub_approve' else 'hub_decline' end, left(p_id, 90),
          jsonb_build_object('via', 'hub', 'request_id', left(p_request, 80), 'reason', left(p_reason, 500)))
  returning id into v;
  return jsonb_build_object('ok', true, 'audit_id', v::text);
end $$;

-- An approval that moves money: listed in the hub, decided in the portal.
create function app._hub_money() returns void language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  raise exception 'This moves money, so it is decided in this business''s portal.' using errcode = 'P0001';
end $$;

insert into app.hub_door_allow (call, name, area, label, path) values
  ('admin_read', 'act_as_log', 'running', 'Act as log', '/admin'),
  ('admin_read', 'attributes', 'running', 'Attributes', '/admin/attributes'),
  ('admin_read', 'content', 'content', 'Content', '/admin/content'),
  ('admin_read', 'permissions', 'running', 'Permissions', '/admin'),
  ('admin_read', 'terms_notices', 'running', 'Terms notices', '/admin/terms'),
  ('staff_do', 'catalog_decide', 'approvals', 'Catalog decide', '/staff/catalog'),
  ('staff_do', 'social_decide', 'content', 'Social decide', '/staff/social'),
  ('staff_read', 'account_risk', 'money', 'Account risk', '/staff/accounts'),
  ('staff_read', 'accounting', 'money', 'Accounting', '/staff/accounting'),
  ('staff_read', 'approvals', 'approvals', 'Approvals', '/staff/approvals'),
  ('staff_read', 'availability', 'work', 'Availability', '/staff/availability'),
  ('staff_read', 'book_search', 'content', 'Book search', '/staff/book'),
  ('staff_read', 'catalog', 'running', 'Catalog', '/staff/catalog'),
  ('staff_read', 'checklists', 'running', 'Checklists', '/staff/checklists'),
  ('staff_read', 'checkout_steps', 'running', 'Checkout steps', '/admin/checkout-steps'),
  ('staff_read', 'claim', 'work', 'Claim', '/staff/claims'),
  ('staff_read', 'claim_kit', 'work', 'Claim kit', '/staff/claims'),
  ('staff_read', 'claims', 'work', 'Claims', '/staff/claims'),
  ('staff_read', 'collections', 'running', 'Collections', '/staff/collections'),
  ('staff_read', 'companies', 'customers', 'Companies', '/staff/companies'),
  ('staff_read', 'currencies', 'running', 'Currencies', '/staff/currencies'),
  ('staff_read', 'drafts', 'content', 'Drafts', '/staff'),
  ('staff_read', 'fee_preview', 'money', 'Fee preview', '/staff/fees'),
  ('staff_read', 'holds', 'running', 'Holds', '/staff'),
  ('staff_read', 'id_checks', 'approvals', 'Id checks', '/staff/id-checks'),
  ('staff_read', 'lead_duplicates', 'leads', 'Lead duplicates', '/staff/leads'),
  ('staff_read', 'money', 'money', 'Money', '/staff/money'),
  ('staff_read', 'plans', 'running', 'Plans', '/staff/plans'),
  ('staff_read', 'price_rules', 'running', 'Price rules', '/staff'),
  ('staff_read', 'privacy', 'running', 'Privacy', '/staff/privacy'),
  ('staff_read', 'promos', 'running', 'Promos', '/staff/promos'),
  ('staff_read', 'quotes', 'work', 'Quotes', '/staff/quotes'),
  ('staff_read', 'rental_rules', 'work', 'Rental rules', '/staff'),
  ('staff_read', 'reports', 'running', 'Reports', '/staff/reports'),
  ('staff_read', 'request_more', 'work', 'Request more', '/staff/requests'),
  ('staff_read', 'reviews', 'content', 'Reviews', '/staff'),
  ('staff_read', 'risk_queue', 'running', 'Risk queue', '/staff/risk'),
  ('staff_read', 'sales', 'work', 'Sales', '/staff/sales'),
  ('staff_read', 'social', 'content', 'Social', '/staff/social'),
  ('staff_read', 'sponsored', 'running', 'Sponsored', '/staff/sponsored'),
  ('staff_read', 'stores', 'work', 'Stores', '/staff/stores'),
  ('staff_read', 'terms_pending', 'running', 'Terms pending', '/admin/terms'),
  ('staff_read', 'wallet', 'money', 'Wallet', '/staff/wallet');

-- Everything waiting for an Admin decision, newest first, in the bridge shape (at most 200).
create function app.internal_approvals() returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(x order by x ->> 'raised_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', 'social_post:' || s.id, 'kind', 'social_post', 'title', initcap(s.channel) || ' post for ' || to_char(s.day, 'FMMon FMDD'),
             'detail', left(s.caption, 280), 'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub', 'role', 'marketing', 'requested_by', 'Monthly plan',
             'url', '/staff/social', 'raised_at', s.created_at, 'due_at', (s.day::timestamp at time zone 'America/Toronto'))
      from app.social_post s where s.status = 'draft'
    union all
    select jsonb_build_object('id', 'listing:' || l.id, 'kind', 'listing', 'title', 'Listing to review: ' || coalesce(nullif(l.title, ''), 'untitled'), 'detail', 'By ' || a.name,
             'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub', 'role', 'support', 'requested_by', a.name,
             'url', '/staff/listings', 'raised_at', l.created_at, 'due_at', null)
      from app.listing l join app.account a on a.id = l.account_id where l.status = 'review'
    union all
    select jsonb_build_object('id', 'application:' || a.id, 'kind', 'application', 'title', a.name || ' wants to list', 'detail', null,
             'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub', 'role', 'support', 'requested_by', a.name,
             'url', '/staff/listers', 'raised_at', a.created_at, 'due_at', null)
      from app.account a where a.lister_status = 'pending'
    union all
    select jsonb_build_object('id', 'content:' || c.id, 'kind', 'content', 'title', 'Catalogue request: ' || c.name, 'detail', null,
             'amount_cents', null, 'currency', null, 'money', false, 'decide', 'hub', 'role', 'marketing', 'requested_by', 'Lister',
             'url', '/staff/catalog', 'raised_at', c.created_at, 'due_at', null)
      from app.catalog_item c where c.status = 'requested'
    union all
    select jsonb_build_object('id', 'id_check:' || i.id, 'kind', 'id_check', 'title', 'ID check for ' || a.name, 'detail', 'Open it to see the document.',
             'amount_cents', null, 'currency', null, 'money', false, 'decide', 'portal', 'role', 'trust_safety', 'requested_by', a.name,
             'url', '/staff/id-checks', 'raised_at', i.created_at, 'due_at', null)
      from app.id_check i join app.account a on a.id = i.account_id where i.status = 'pending'
    union all
    select jsonb_build_object('id', 'refund:' || r.id, 'kind', 'refund', 'title', 'Refund on ' || q.number, 'detail', left(r.reason, 280),
             'amount_cents', r.amount_cents, 'currency', 'CAD', 'money', true, 'decide', 'portal', 'role', 'finance', 'requested_by', coalesce(st.name, 'Cancellation rules'),
             'url', '/staff/approvals', 'raised_at', r.created_at, 'due_at', null)
      from app.refund_ask r join app.rent_request q on q.id = r.request_id left join app.staff st on st.id = r.asked_by where r.status = 'waiting'
    union all
    select jsonb_build_object('id', 'claim:' || c.id, 'kind', 'claim', 'title', initcap(c.kind) || ' claim', 'detail', null,
             'amount_cents', c.amount_cents, 'currency', 'CAD', 'money', true, 'decide', 'portal', 'role', 'support', 'requested_by', 'Lister',
             'url', '/staff/claims/' || c.id, 'raised_at', c.created_at, 'due_at', null)
      from app.claim c where c.status = 'open'
    limit 200) q(x) $$;

create function app.internal_approval_decide(p_staff uuid, p_id text, p_approve boolean, p_reason text, p_request text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_kind text := split_part(p_id, ':', 1); v_ref uuid;
begin
  if not p_approve and length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why it is declined.' using errcode = 'P0001'; end if;
  begin v_ref := split_part(p_id, ':', 2)::uuid; exception when others then raise exception 'That item was not found.' using errcode = 'P0001'; end;
  case v_kind
    when 'social_post' then
      perform app._hub_door(p_staff, 'staff_do', 'social_decide', jsonb_build_object('id', v_ref, 'do', case when p_approve then 'approve' else 'reject' end));
    when 'listing' then
      perform app._hub_door(p_staff, 'ops_do', 'listing_decide', jsonb_build_object('id', v_ref, 'approve', p_approve, 'note', p_reason));
    when 'application' then
      perform app._hub_door(p_staff, 'ops_do', 'lister_decide', jsonb_build_object('id', v_ref, 'approve', p_approve));
    when 'content' then
      if not p_approve and length(btrim(p_reason)) < 10 then raise exception 'Write the reason the lister will read (at least 10 characters).' using errcode = 'P0001'; end if;
      perform app._hub_door(p_staff, 'staff_do', 'catalog_decide', jsonb_build_object('id', v_ref, 'approve', p_approve, 'note', p_reason));
    when 'id_check' then raise exception 'Open the ID check in EJAR to see the document.' using errcode = 'P0001';
    when 'refund', 'claim' then perform app._hub_money();
    else raise exception 'That item was not found.' using errcode = 'P0001';
  end case;
  return app._hub_decided(p_staff, p_id, p_approve, p_reason, p_request);
end $$;

do $$
declare f text;
begin
  foreach f in array array['app._hub_door(uuid, text, text, jsonb)', 'app._hub_decided(uuid, text, boolean, text, text)', 'app._hub_money()'] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
  foreach f in array array['app.hub_door(uuid, text, text, jsonb, text)', 'app.hub_catalog()', 'app.internal_approvals()', 'app.internal_approval_decide(uuid, text, boolean, text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);

  end loop;
end $$;

-- The server reaches the bridge through app.api, like every other hub call (the names are on app.api_allow).
create function app.api_int_approvals(p jsonb) returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$ select app.internal_approvals() $$;
create function app.api_int_approval_decide(p jsonb) returns jsonb language sql security definer set search_path = pg_catalog, pg_temp as $$
  select app.internal_approval_decide((p ->> 'staff_id')::uuid, p ->> 'id', coalesce((p ->> 'approve')::boolean, false), p ->> 'reason', p ->> 'request_id') $$;
create function app.api_int_hub_catalog(p jsonb) returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$ select app.hub_catalog() $$;
create function app.api_int_hub_door(p jsonb) returns jsonb language sql security definer set search_path = pg_catalog, pg_temp as $$
  select app.hub_door((p ->> 'staff_id')::uuid, p ->> 'call', p ->> 'name', coalesce(p -> 'params', '{}'::jsonb), p ->> 'request_id') $$;
revoke all on function app.api_int_approvals(jsonb), app.api_int_approval_decide(jsonb), app.api_int_hub_catalog(jsonb), app.api_int_hub_door(jsonb) from public, anon, authenticated, service_role;
insert into app.api_allow (name) values ('int_approvals'), ('int_approval_decide'), ('int_hub_catalog'), ('int_hub_door');

update app.schema_marker set version = 78, applied_at = now();
