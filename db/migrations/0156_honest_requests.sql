-- 0156 REQ-031: a renter is never told that a shop was asked when it was not. A shop that has not joined gets nothing from us, so
-- 1. the renter gets an email that says a person on our team contacts the shop (Support has the To do since 0142);
-- 2. "we asked someone else" and "nobody has said yes" say who was really asked, and nothing is sent when nobody was;
-- 3. an item says its kind (for its example picture) and the page of the shop it was read from.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.source_items(jsonb)'::regprocedure, $a$'real', i.ref is not null,$a$, $b$'real', i.ref is not null, 'tag', i.tag, 'url', i.url,$b$);

-- the kind on every row of a shop's items too, so an item keeps one picture everywhere
select pg_temp.patch_fn('app.stock_row(uuid, text, text, integer, integer, integer, integer, text, timestamp with time zone, text, text, text, boolean, numeric)'::regprocedure,
  $a$'joined', p_joined,$a$, $b$'joined', p_joined, 'tag', (select tag from app.source_item where id = p_id),$b$);

insert into app.push_code (code, topic, urgent, why) values ('renter_ask_team', null, false, 'the answer to what they just did in the app');
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $a$'notices', app.item_ask_notify(v.id));$a$,
  $b$'notices', app.item_ask_notify(v.id) || case when b.claimed_at is null then jsonb_build_array(jsonb_build_object('code', 'renter_ask_team', 'to', jsonb_build_array(r.email),
    'data', jsonb_build_object('renter_first', app.first_name(r.name), 'business', b.name, 'slug', b.slug, 'title', i.title, 'start_date', v.start_date, 'end_date', v.end_date))) else '[]'::jsonb end);$b$);

-- how many people of Ajar a request really reached: a lister, or a shop that has joined
create function app.ask_reached(p_chain uuid, p_hop integer default null) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select count(*)::integer from app.item_ask a left join app.source_item i on i.id = a.item_id left join app.source_business b on b.id = i.business_id
   where a.chain_id = p_chain and (p_hop is null or a.hop = p_hop) and (a.item_id is null or b.claimed_at is not null) $$;
revoke all on function app.ask_reached(uuid, integer) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.item_ask_chase(timestamp with time zone)'::regprocedure, $a$'first_title', v_first, 'title', cand.title, 'start_date'$a$, $b$'first_title', v_first, 'first_told', app.ask_reached(c.chain_id, 0) > 0, 'title', cand.title, 'start_date'$b$);
select pg_temp.patch_fn('app.item_ask_chase(timestamp with time zone)'::regprocedure, $a$    insert into app.todo (title, priority, source, kind, role, url, subject)
    values (left('Nobody left$a$, $b$    -- only shops that have not joined were near: the renter already reads that our team contacts the shop, and Support has that To do
    continue when app.ask_reached(c.chain_id) = 0;
    insert into app.todo (title, priority, source, kind, role, url, subject)
    values (left('Nobody left$b$);
-- the removal page says what happened: a shop with an account stays, its address gets no more invitations
select pg_temp.patch_fn('app.source_opt_out(jsonb)'::regprocedure, $a$then return jsonb_build_object('ok', true, 'business', b.name); end if;$a$, $b$then return jsonb_build_object('ok', true, 'business', b.name, 'stays', b.claimed_at is not null and b.opted_out_at is null); end if;$b$);
update app.schema_marker set version = 156, applied_at = now();
