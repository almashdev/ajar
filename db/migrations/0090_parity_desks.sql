-- 0090 parity desks (REQ-068): the staff desks the reference platform has and Ajar lacked: Unanswered (everything a person waits on),
-- Messages (rent request conversations), Live (what is out now, pickups and returns today) and Deposits (holds still on a card).
-- Reads only. Closing a to do, answering a request and releasing a deposit use the doors that already exist.
-- ported from carmacars staff unanswered, inbox, now and deposits desks, re-written for rent requests.
create function app.d_unanswered(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(x order by (x ->> 'since')), '[]'::jsonb) from (
    select jsonb_build_object('kind', 'request', 'id', q.id, 'label', 'Rent request ' || q.number || ' for ' || l.title, 'since', q.created_at, 'url', '/staff/requests/' || q.id,
      'owner', (select name from app.staff where id = q.assignee_staff_id)) as x
    from app.rent_request q join app.listing l on l.id = q.listing_id where q.status in ('new', 'needs_info') and q.answered_at is null
    union all
    select jsonb_build_object('kind', 'message', 'id', q.id, 'label', 'Message on ' || q.number || ' from the ' || m.from_role, 'since', m.at, 'url', '/staff/requests/' || q.id,
      'owner', (select name from app.staff where id = q.assignee_staff_id))
    from app.rent_request q join lateral (select from_role, at from app.rent_request_message x where x.request_id = q.id and not x.staff_only order by x.at desc limit 1) m on true
    where q.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active') and m.from_role in ('renter', 'lister') and m.at < now() - interval '1 hour'
    union all
    select jsonb_build_object('kind', 'lead', 'id', d.id, 'label', 'Lead from ' || d.source, 'since', d.created_at, 'url', '/staff/leads/' || d.id, 'owner', (select name from app.staff where id = d.owner_id))
    from app.lead d where d.status = 'new' and d.owner_id is null) q $$;

create function app.d_inbox(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.at desc), '[]'::jsonb) from (
    select q.id, q.number, q.status, l.title as listing, m.from_role as last_from, left(m.body, 160) as last_body, m.at,
      (select count(*) from app.rent_request_message x where x.request_id = q.id and not x.staff_only)::integer as messages,
      (m.from_role in ('renter', 'lister') and q.status in ('new', 'needs_info', 'offered', 'accepted', 'confirmed', 'active')) as needs_reply
    from app.rent_request q join app.listing l on l.id = q.listing_id
    join lateral (select from_role, body, at from app.rent_request_message x where x.request_id = q.id and not x.staff_only order by x.at desc limit 1) m on true
    order by m.at desc limit 200) t $$;

-- Live: what is happening today. Out now (active), due back today or late, starting today or tomorrow.
create function app.d_live(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with today as (select (now() at time zone 'America/Toronto')::date as d),
  r as (
    select q.id, q.number, q.status, q.start_date, q.end_date, l.title as listing, a.name as renter, o.name as lister
    from app.rent_request q join app.listing l on l.id = q.listing_id join app.account a on a.id = q.renter_id join app.account o on o.id = q.lister_id
    where q.status in ('confirmed', 'active', 'returned'))
  select jsonb_build_object(
    'out_now', (select coalesce(jsonb_agg(to_jsonb(r) order by r.end_date), '[]'::jsonb) from r, today where r.status = 'active' and r.end_date >= today.d),
    'late', (select coalesce(jsonb_agg(to_jsonb(r) order by r.end_date), '[]'::jsonb) from r, today where r.status = 'active' and r.end_date < today.d),
    'pickups', (select coalesce(jsonb_agg(to_jsonb(r) order by r.start_date), '[]'::jsonb) from r, today where r.status = 'confirmed' and r.start_date between today.d and today.d + 1),
    'returns_today', (select coalesce(jsonb_agg(to_jsonb(r) order by r.number), '[]'::jsonb) from r, today where r.status = 'active' and r.end_date = today.d)) $$;

-- Deposits: holds still on a renter's card, and holds that failed. Finance releases one from the request page (d_deposit_release).
create function app.d_deposits(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.end_date, t.number), '[]'::jsonb) from (
    select q.id, q.number, q.status, q.end_date, l.title as listing, q.deposit_cents, y.status as hold, q.deposit_error,
      (q.status in ('returned', 'closed', 'cancelled') and y.status = 'authorized') as ready,
      (select count(*) from app.claim c where c.request_id = q.id and c.status in ('open', 'approved'))::integer as open_claims
    from app.rent_request q join app.listing l on l.id = q.listing_id left join app.payment y on y.id = q.deposit_payment_id
    where q.deposit_released_at is null and (y.status = 'authorized' or q.deposit_error is not null)
    order by q.end_date, q.number limit 300) t $$;

revoke all on function app.d_unanswered(jsonb), app.d_inbox(jsonb), app.d_live(jsonb), app.d_deposits(jsonb) from public, anon, authenticated;
grant execute on function app.d_unanswered(jsonb), app.d_inbox(jsonb), app.d_live(jsonb), app.d_deposits(jsonb) to service_role;
insert into app.door_allow (call, name) values ('staff_read', 'unanswered'), ('staff_read', 'inbox'), ('staff_read', 'live'), ('staff_read', 'deposits');
insert into app.hub_door_allow (call, name, area, label, path) values
  ('staff_read', 'unanswered', 'inbox', 'Unanswered', '/staff/unanswered'), ('staff_read', 'inbox', 'inbox', 'Messages', '/staff/inbox'),
  ('staff_read', 'live', 'running', 'Live', '/staff/live'), ('staff_read', 'deposits', 'money', 'Deposits', '/staff/deposits');
update app.schema_marker set version = 90, applied_at = now();
