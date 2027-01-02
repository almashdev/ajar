-- 0287 The shared staff tools say what the person wrote, and who to answer first (REQ-046, REQ-141).
-- 1. The hub's feeds of leads and rent requests carry the person's own words; a lead also carries its heat.
-- 2. How hot a lead is has one rule, here (kit sql/lead-heat.sql.tmpl). The leads page, the app, "take the next lead" and the
--    hub read it. The list is cut at 200 after it is ordered, so an old hot lead stays in it.
-- 3. The To do of a waiting chat says the person's last three messages (kit sql/reply-words-all.sql.tmpl).
-- 4. Staff answer inside a renter and lister conversation: both read it and both are emailed.
-- 5. The pay page of a tip reads the tip itself: its own currency, its rental, and an e-Transfer that was reported. The renter
--    gets a receipt for a tip (renter_balance_paid), as for every other payment.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_staff_tools.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $patch$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $patch$;

-- 2. the heat
create function app.lead_heat_of(l jsonb, p_now timestamptz default now()) returns jsonb
language sql stable set search_path = pg_catalog, pg_temp as $$
  with x as (
    select (l ->> 'created_at')::timestamptz as made, (l ->> 'last_contact_at')::timestamptz as spoke, coalesce((l ->> 'follow_up_at')::timestamptz <= p_now, false) as due,
           l ->> 'form' as form, l ->> 'source' as source
     where l ->> 'status' in ('new', 'contacted', 'qualified', 'quoted')),
  p as (
    select w.n, w.why from x cross join lateral (values
      (case when due then 40 end, 'contact is due'),
      (case when spoke is not null then null when made > p_now - interval '1 hour' then 35 end, 'just came in'),
      (case when spoke is null and made <= p_now - interval '1 hour' and made > p_now - interval '1 day' then 25 end, 'came in today, no answer yet'),
      (case when spoke is null and made <= p_now - interval '1 day' then 15 end, 'nobody has answered yet'),
      (case when form in ('rent_request', 'item_ask', 'wanted') then 20 end, 'asked for a price'),
      (case when source = 'missed_call' then 20 end, 'called us'),
      (case when nullif(btrim(l ->> 'message'), '') is not null and coalesce(source, '') not in ('unfinished_form', 'phone_box') and coalesce(form, '') not in ('rent_request', 'item_ask', 'wanted') then 10 end, 'wrote to us'),
      (case when nullif(l ->> 'phone', '') is not null then 10 end, 'left a phone number'),
      (case when spoke > p_now - interval '1 day' and not due then -20 end, null),
      (case when l ->> 'in_service_area' = 'false' then -30 end, null),
      (case when form = 'game' then -20 end, null),
      (case when made < p_now - interval '14 days' then -15 end, null)) w(n, why)
     where w.n is not null),
  s as (select greatest(0, coalesce(sum(n), 0))::int as score, coalesce(jsonb_agg(why order by n desc, why) filter (where why is not null), '[]') as why from p)
  select jsonb_build_object('score', score, 'level', case when score >= 45 then 'hot' when score >= 25 then 'warm' else 'cool' end, 'why', why) from s;
$$;
revoke all on function app.lead_heat_of(jsonb, timestamptz) from public, anon, authenticated;

select pg_temp.patch_fn('app.d_leads(jsonb)'::regprocedure, $o$from (select * from app.lead where$o$,
  $n$from (select d.*, h.heat from app.lead d cross join lateral (select app.lead_heat_of(to_jsonb(d)) as heat) h where$n$);
select pg_temp.patch_fn('app.d_leads(jsonb)'::regprocedure, $o$'claim_until', claim_until,$o$, $n$'claim_until', claim_until, 'heat', heat,$n$);
-- both places: the order of the 200 that are kept and the order they are shown in
select pg_temp.patch_fn('app.d_leads(jsonb)'::regprocedure, $o$then created_at end, created_at desc$o$,
  $n$then created_at end, case when coalesce(p ->> 'sort', '') = '' then (heat ->> 'score')::integer end desc nulls last, created_at desc$n$);
select pg_temp.patch_fn('app.lead_take(uuid,jsonb)'::regprocedure, $o$order by (l.created_at > now() - interval '24 hours') desc, l.created_at limit 1$o$,
  $n$order by (app.lead_heat_of(to_jsonb(l)) ->> 'score')::integer desc, l.created_at limit 1$n$);

-- 1. what they wrote, in one line of at most 500 characters; a lead with no message says the item it came from
create function app.one_line(p_text text) returns text language sql immutable set search_path = pg_catalog, pg_temp as $$
  select nullif(left(btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')), 500), '') $$;
create function app.lead_words(l app.lead) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(app.one_line(l.message), (select app.one_line(case l.source when 'phone_box' then 'Left a number while looking at ' when 'unfinished_form' then 'Started a form and did not send it, about ' else 'About ' end || i.title)
    from app.listing i where i.slug = substring(l.path from '^/listing/([a-z0-9-]+)$'))) $$;
revoke all on function app.one_line(text), app.lead_words(app.lead) from public, anon, authenticated;
select pg_temp.patch_fn('app.lead_row(app.lead)'::regprocedure, $o$'url', '/staff/leads/' || l.id)$o$,
  $n$'url', '/staff/leads/' || l.id, 'message', app.lead_words(l), 'heat', (app.lead_heat_of(to_jsonb(l)) ->> 'score')::integer)$n$);
select pg_temp.patch_fn('app.order_row(app.rent_request)'::regprocedure, $o$'url', '/staff/requests/' || q.id)$o$,
  $n$'url', '/staff/requests/' || q.id,
    'message', (select app.one_line(m.body) from app.rent_request_message m where m.request_id = q.id and m.from_role = 'renter' and not m.staff_only order by m.at, m.id limit 1))$n$);

-- 3. the waiting chat. Each message is cut by itself, so long older ones never push the newest out.
create or replace function app.reply_todo_words() returns integer
language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  with w as (
    select t.id, '/staff/chat?c=' || c.ref as url, 'They wrote: ' || nullif(m.body, '') as detail
      from app.todo t
      cross join lateral (select case when split_part(t.source, ':', 3) ~ '^[0-9a-f]{8}-[0-9a-f-]{27}$' then split_part(t.source, ':', 3)::uuid end as ref) c
      left join lateral (select string_agg(case when length(y.body) > 120 then left(y.body, 117) || '...' else y.body end, ' / ' order by y.id) as body
                           from (select x.id, x.at, max(x.at) over () as last, btrim(regexp_replace(x.body, '\s+', ' ', 'g')) as body from app.chat_message x
                                  where x.conversation_id = c.ref and x.sender = 'visitor' order by x.id desc limit 3) y
                          where y.body <> '' and y.at > y.last - interval '1 day') m on true
     where t.done_at is null and t.source like 'reply_unanswered:chat:%' and c.ref is not null
       -- a To do that others were joined into keeps its own words
       and coalesce(jsonb_array_length(nullif(to_jsonb(t) -> 'merged', 'null')), 0) = 0)
  update app.todo t set url = w.url, detail = coalesce(w.detail, t.detail) from w
   where t.id = w.id and (t.url is distinct from w.url or (w.detail is not null and t.detail is distinct from w.detail));
  get diagnostics n = row_count;
  return n;
end $$;

-- 4. the team writes in the conversation. Phone numbers and emails are hidden, as in every message there.
create function app.d_request_message(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v_text text := btrim(coalesce(p ->> 'text', ''));
begin
  perform app.need_role('admin', 'support', 'trust_safety');
  if length(v_text) = 0 or length(v_text) > 2000 then raise exception 'Write a message of up to 2,000 characters.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') for update;
  if q.id is null then raise exception 'That request was not found.' using errcode = 'P0001'; end if;
  if q.status not in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active', 'returned') then raise exception 'This request is closed to new messages. Call or email the person instead.' using errcode = 'P0001'; end if;
  v_text := left(app.mask_contact(v_text), 2000);
  insert into app.rent_request_message (request_id, from_role, body, author) values (q.id, 'staff', v_text, app.me());
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'notices', (select jsonb_agg(jsonb_build_object('code', 'rental_team_message', 'to', jsonb_build_array(a.email),
      'data', jsonb_build_object('first', app.first_name(a.name), 'title', l.title, 'number', q.number, 'id', q.id, 'message', v_text, 'role', case when a.id = q.renter_id then 'renter' else 'lister' end)))
    from app.account a join app.listing l on l.id = q.listing_id where a.id in (q.renter_id, q.lister_id)));
end $$;
insert into app.door_allow (call, name) values ('staff_do', 'request_message');
insert into app.door_area (name, area) values ('request_message', 'rentals');
insert into app.door_role (name, roles) values ('request_message', array['support', 'trust_safety']);

-- 5. the tip behind a pay link
create function app.api_tip_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', t.number, 'kind', 'tip', 'title', f.reason, 'amount_cents', f.amount_cents, 'currency', t.currency, 'status', f.status, 'request_id', t.request_id, 'sent', f.sent_at is not null)
    from app.payment_request f join app.tip t on t.number = f.reference where f.token_sha256 = p ->> 'token_sha256' $$;
insert into app.api_allow (name) values ('tip_view');
-- the lister is told and the renter gets a receipt, once
create or replace function app.api_tip_notices(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb;
begin
  with t as (update app.tip set noticed_at = now() where status = 'paid' and noticed_at is null returning *)
  select coalesce(jsonb_agg(x.n), '[]'::jsonb) into v
  from t join app.rent_request q on q.id = t.request_id join app.listing l on l.id = q.listing_id join app.account o on o.id = t.lister_id
  cross join lateral (
    select jsonb_build_object('code', 'lister_tip_received', 'to', jsonb_build_array(o.email),
      'data', jsonb_build_object('first', app.first_name(o.name), 'title', l.title, 'number', q.number, 'tip_cents', t.cents, 'currency', t.currency, 'note', t.note, 'id', q.id))
    union all
    select jsonb_set(r.n, '{data}', (r.n -> 'data') || jsonb_build_object('title', 'your tip on ' || l.title, 'currency', t.currency)) from jsonb_array_elements(app.owed_receipt(q, t.number, t.cents)) r(n)) x(n);
  return jsonb_build_object('notices', v);
end $$;
revoke all on function app.d_request_message(jsonb), app.api_tip_view(jsonb) from public, anon, authenticated;
update app.schema_marker set version = 287, applied_at = now();
