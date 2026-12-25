-- 0159 REQ-122: a listing says everything a renter wants to know.
-- 1. what is included, in the lister's own words, one thing a line;
-- 2. the calendar of the next six months: days that are taken, and days without pickup or return, as ranges;
-- 3. what a weekend costs, worked out by the same function as the checkout;
-- 4. who rents it out: the checks they passed (email, phone, ID), finished rentals, their other items, their shop's picture;
-- 5. the area as a point about 1 km wide, never the address;
-- 6. questions on a listing: a member asks, the lister answers, and the answer stands on the page for everyone.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table app.listing add column included text not null default '' check (length(included) <= 1000);
select pg_temp.patch_fn('app.api_listing_save(jsonb)'::regprocedure, $a$    price_day_cents = case when f ? 'price_day'$a$, $b$    included = case when f ? 'included' then left(btrim(f ->> 'included'), 1000) else included end,
    price_day_cents = case when f ? 'price_day'$b$);
select pg_temp.patch_fn('app.api_listing_duplicate(jsonb)'::regprocedure, $a$description, rules, price_day_cents$a$, $b$description, rules, included, price_day_cents$b$);
select pg_temp.patch_fn('app.api_listing_duplicate(jsonb)'::regprocedure, $a$l.description, l.rules, l.price_day_cents$a$, $b$l.description, l.rules, l.included, l.price_day_cents$b$);
-- two details every thing has, where a category did not ask for them yet; Admin can hide or change them as before
insert into app.category_attribute (category_id, key, label, kind, sort) select c.id, x.key, x.label, 'text', x.sort from app.category c, (values ('brand_model', 'Brand and model', 10), ('size_weight', 'Size or weight', 20)) x (key, label, sort)
  where c.id not in ('stays', 'chauffeur', 'books-media') and not exists (select 1 from app.category_attribute a where a.category_id = c.id and (a.key = x.key or a.key = split_part(x.key, '_', 1)));

create table app.listing_question (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references app.listing(id) on delete cascade,
  asker_id uuid not null references app.account(id) on delete cascade,
  body text not null check (length(body) between 5 and 500),
  answer text check (length(answer) between 1 and 1000),
  status text not null default 'open' check (status in ('open', 'answered', 'hidden')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check ((status = 'answered') <= (answer is not null))
);
create index listing_question_listing on app.listing_question (listing_id, status, created_at desc);
create index listing_question_asker on app.listing_question (asker_id, created_at desc);
alter table app.listing_question enable row level security;
revoke all on app.listing_question from public, anon, authenticated, service_role;

-- days in a row become one range
create function app.day_ranges(p_days date[]) returns jsonb language sql immutable set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('from', f, 'to', t) order by f), '[]'::jsonb)
    from (select min(d) as f, max(d) as t from (select d, d - (row_number() over (order by d))::integer as g from (select distinct unnest(p_days) as d) u) r group by g) x $$;
-- the calendar of a listing for so many days from today (Toronto): the same rules as a booking (units_free, is_closed)
create function app.listing_calendar(l app.listing, p_days integer default 183) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with t as (select (now() at time zone 'America/Toronto')::date as d0), days as (select x::date as d from t, generate_series(t.d0, t.d0 + p_days, interval '1 day') x),
    busy as (select 1 where exists (select 1 from app.listing_block b, t where b.listing_id = l.id and b.end_date >= t.d0) or exists (select 1 from app.rent_request q where q.listing_id = l.id and q.status in ('offered', 'accepted', 'confirmed', 'active'))),
    shut as (select 1 where exists (select 1 from app.closed_day c where c.listing_id = l.id or c.account_id = l.account_id or (c.listing_id is null and c.account_id is null)))
  select jsonb_build_object('until', (select max(d) from days),
    'booked', app.day_ranges(case when l.units < 1 or exists (select 1 from busy) then (select array_agg(d) from days where app.units_free(l, d, d) <= 0) end),
    'closed', app.day_ranges(case when exists (select 1 from shut) then (select array_agg(d) from days where app.is_closed(l, d)) end)) $$;
-- the next Saturday and Sunday that are free, priced as the checkout prices them (the lister's own rules for busy days included)
create function app.listing_weekend(l app.listing) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('start', s, 'end', s + 1, 'cents', (app.quote(l, s, s + 1) ->> 'subtotal_cents')::integer)
    from (select x::date as s from generate_series((now() at time zone 'America/Toronto')::date + 1, (now() at time zone 'America/Toronto')::date + 60, interval '1 day') x
      where extract(dow from x) = 6 and x::date >= coalesce(l.available_from, x::date) and app.units_free(l, x::date, x::date + 1) > 0 and not app.is_closed(l, x::date) and not app.is_closed(l, x::date + 1) order by x limit 1) w
   where l.price_day_cents is not null and l.rent_mode <> 'hourly' and l.sale_mode <> 'sell' and l.min_days <= 2 $$;
-- who rents it out: facts we hold about the member, for the listing and the member's page
create function app.lister_facts(p_account uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('email_checked', a.email_verified_at is not null, 'phone_checked', a.phone_verified_at is not null,
      'id_checked', exists (select 1 from app.id_check c where c.account_id = a.id and c.status = 'approved' and c.valid_until >= (now() at time zone 'America/Toronto')::date),
      'rentals', (select count(*) from app.rent_request q where q.lister_id = a.id and q.status in ('returned', 'closed')),
      'logo', (select logo_key from app.shop where account_id = a.id))
    from app.account a where a.id = p_account $$;

-- the questions on a listing: answered ones for everyone, and the reader's own that wait
create function app.questions_json(p_listing uuid, p_viewer uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', app.mask_contact(x.body), 'answer', app.mask_contact(x.answer), 'status', x.status, 'at', x.created_at, 'answered_at', x.answered_at, 'mine', x.asker_id = p_viewer) order by x.status desc, coalesce(x.answered_at, x.created_at) desc), '[]'::jsonb)
    from (select * from app.listing_question q where q.listing_id = p_listing and (q.status = 'answered' or (q.status = 'open' and q.asker_id = p_viewer)) order by q.status desc, coalesce(q.answered_at, q.created_at) desc limit 30) x $$;

create function app.api_question_ask(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare l app.listing; a app.account; o app.account; v_body text := btrim(regexp_replace(coalesce(p ->> 'body', ''), '\s+', ' ', 'g')); q app.listing_question;
begin
  select * into a from app.account where id = app.uuid_of(p, 'account_id') and suspended_at is null and deleted_at is null;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if a.email_verified_at is null then raise exception 'Confirm your email first. The link is in your inbox.' using errcode = 'P0001'; end if;
  select * into l from app.listing where slug = p ->> 'slug' and status = 'published';
  if l.id is null then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
  if l.account_id = a.id then raise exception 'This is your own listing.' using errcode = 'P0001'; end if;
  perform app.block_refuse(a.id, l.account_id, 'This listing takes no questions right now.');
  if length(v_body) < 5 then raise exception 'Write your question first.' using errcode = 'P0001'; end if;
  if length(v_body) > 500 then raise exception 'Keep your question under 500 characters.' using errcode = 'P0001'; end if;
  if (select count(*) from app.listing_question where listing_id = l.id and asker_id = a.id and status = 'open') >= 3 then raise exception 'Three of your questions here still wait for an answer.' using errcode = 'P0001'; end if;
  select * into o from app.account where id = l.account_id;
  insert into app.listing_question (listing_id, asker_id, body) values (l.id, a.id, v_body) returning * into q;
  return jsonb_build_object('id', q.id, 'notices', jsonb_build_array(jsonb_build_object('code', 'lister_question_new', 'to', jsonb_build_array(o.email),
    'data', jsonb_build_object('listing_id', l.id, 'slug', l.slug, 'title', l.title, 'asker_first', app.first_name(a.name), 'question', app.mask_contact(q.body)))));
end $$;
-- the lister answers (again, to correct it) or takes a question away
create function app.api_question_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.listing_question; l app.listing; a app.account; v_answer text := btrim(coalesce(p ->> 'answer', '')); v_first boolean;
begin
  select x.* into q from app.listing_question x join app.listing y on y.id = x.listing_id where x.id = app.uuid_of(p, 'id') and y.account_id = app.uuid_of(p, 'account_id') for update of x;
  if q.id is null then raise exception 'That question was not found.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'hide' then update app.listing_question set status = 'hidden' where id = q.id; return jsonb_build_object('ok', true, 'notices', '[]'::jsonb); end if;
  if v_answer = '' then raise exception 'Write your answer first.' using errcode = 'P0001'; end if;
  if length(v_answer) > 1000 then raise exception 'Keep your answer under 1,000 characters.' using errcode = 'P0001'; end if;
  v_first := q.status = 'open';
  update app.listing_question set answer = v_answer, status = 'answered', answered_at = coalesce(answered_at, now()) where id = q.id returning * into q;
  select * into l from app.listing where id = q.listing_id; select * into a from app.account where id = q.asker_id;
  return jsonb_build_object('ok', true, 'notices', case when v_first and l.status = 'published' and a.suspended_at is null and a.deleted_at is null then jsonb_build_array(jsonb_build_object('code', 'renter_question_answered', 'to', jsonb_build_array(a.email),
    'data', jsonb_build_object('slug', l.slug, 'title', l.title, 'renter_first', app.first_name(a.name), 'question', app.mask_contact(q.body), 'answer', app.mask_contact(q.answer)))) else '[]'::jsonb end);
end $$;
revoke all on function app.day_ranges(date[]), app.listing_calendar(app.listing, integer), app.listing_weekend(app.listing), app.lister_facts(uuid), app.questions_json(uuid, uuid), app.api_question_ask(jsonb), app.api_question_answer(jsonb) from public, anon, authenticated, service_role;
insert into app.api_allow (name) values ('question_ask'), ('question_answer');
insert into app.push_code (code, topic, urgent, why) values ('lister_question_new', 'messages', false, null), ('renter_question_answered', 'messages', false, null);

select pg_temp.patch_fn('app.listing_mine_json(app.listing)'::regprocedure, $a$  select jsonb_build_object('id', l.id,$a$, $b$  select jsonb_build_object('included', l.included,
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'body', app.mask_contact(x.body), 'answer', x.answer, 'status', x.status, 'at', x.created_at) order by x.status desc, x.created_at desc), '[]'::jsonb) from (select * from app.listing_question where listing_id = l.id and status <> 'hidden' order by status desc, created_at desc limit 50) x))
    || jsonb_build_object('id', l.id,$b$);

select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $a$return app.listing_card(l) || $a$, $b$return app.listing_card(l) || jsonb_build_object('included', app.mask_contact(l.included), 'calendar', app.listing_calendar(l), 'weekend', app.listing_weekend(l), 'questions', app.questions_json(l.id, v_viewer),
    'area', (select jsonb_build_object('lat', round(pl.lat, 2), 'lng', round(pl.lng, 2)) from app.place pl where pl.id = l.place_id and pl.lat is not null)) || $b$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $a$app.rating_of(null, a.id)),
    'booked', (select$a$, $b$app.rating_of(null, a.id)) || app.lister_facts(a.id),
    'lister_items', (select coalesce(jsonb_agg(app.listing_card(x)), '[]'::jsonb) from (select * from app.listing x where x.status = 'published' and x.account_id = l.account_id and x.id <> l.id order by (x.category_id = l.category_id) desc, x.published_at desc limit 8) x),
    'booked', (select$b$);
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $a$'label', c.label, 'value', x.value)$a$, $b$'label', c.label, 'value', app.mask_contact(x.value))$b$);
-- a member's questions are in the copy of their data and go with the account
select pg_temp.patch_fn('app.privacy_export(uuid)'::regprocedure, $a$    'made_at', now())$a$, $b$    'questions', (select coalesce(jsonb_agg(jsonb_build_object('listing', l.title, 'question', q.body, 'at', q.created_at) order by q.created_at), '[]'::jsonb) from app.listing_question q join app.listing l on l.id = q.listing_id where q.asker_id = p_account),
    'made_at', now())$b$);
select pg_temp.patch_fn('app.account_erase(uuid)'::regprocedure, $a$  delete from app.saved_listing where$a$, $b$  delete from app.listing_question where asker_id = p_account;
  delete from app.saved_listing where$b$);
-- similar items: a full row, and none that already stands under "More from this lister"
select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $a$x.category_id = l.category_id and x.id <> l.id order by (x.place_id = l.place_id) desc, x.published_at desc limit 4)$a$,
  $b$x.category_id = l.category_id and x.id <> l.id order by (x.account_id = l.account_id), (x.place_id = l.place_id) desc, x.published_at desc limit 8)$b$);
select pg_temp.patch_fn('app.api_shop_get(jsonb)'::regprocedure, $a$'reviews', app.reviews_json(null, a.id, 10))$a$, $b$'reviews', app.reviews_json(null, a.id, 10)) || app.lister_facts(a.id)$b$);
update app.schema_marker set version = 159, applied_at = now();
