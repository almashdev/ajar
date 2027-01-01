-- 0268_mail_holder. See docs/changes/0268_mail_holder.md.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- An email from somebody a colleague already talks to is that colleague's for an hour, then an agent answers it; and nobody gets a follow-up to an
-- email that was no sales question (platform REQ-142, REQ-145). Apply after mail-answer and follow-ups, with pg_temp.patch_fn in front.
create function app._mail_holder(p_email text) returns uuid language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select l.owner_id from app.lead l where lower(l.email) = lower(p_email) and l.status in ('new', 'contacted', 'qualified', 'quoted') and l.owner_id is not null
     and not exists (select 1 from app.agent_role g where g.staff_id = l.owner_id) order by l.created_at desc limit 1 $$;
select pg_temp.patch_fn('app._mail_desk(text,jsonb)'::regprocedure, $o$  update app.inbound_mail set lead_id = m.lead_id, $o$,
  $n$  update app.lead l set owner_id = app._mail_holder(m.from_address) where l.id = m.lead_id and l.owner_id is null and app._mail_holder(m.from_address) is not null;
  update app.inbound_mail set why = case when found then 'held' end, lead_id = m.lead_id, $n$);
-- nobody waits for a colleague who is away: after an hour without an answer the lead is free again
create function app._mail_release(p_now timestamptz default now()) returns integer language sql security definer set search_path = pg_catalog, pg_temp as $$
  with m as (update app.inbound_mail set why = null where why = 'held' and lead_id is not null and created_at < p_now - interval '1 hour' returning lead_id),
  r as (update app.lead l set owner_id = null from m where l.id = m.lead_id and l.status = 'new' and l.last_contact_at is null returning 1) select count(*)::integer from r $$;
select pg_temp.patch_fn('app._agent_follow_watch(timestamptz)'::regprocedure, $o$begin
$o$, $n$begin
  perform app._mail_release(p_now);
$n$);

-- a question by email about something they already have with us, or to the privacy desk, gets its answer and no follow-up
alter function app._agent_follow_ok(app.lead) rename to _agent_follow_ok_lead;
create function app._agent_follow_ok(l app.lead) returns boolean language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select app._agent_follow_ok_lead(l) and (l.source is distinct from 'email' or not exists (select 1 from app.inbound_mail m where m.lead_id = l.id and m.to_address ~* 'privacy@')
     and not exists (select 1 from app._mail_people(lower(l.email)) q cross join lateral app._mail_open(q.person) o)) $$;
-- a colleague who holds any open lead of this person is talking to them
select pg_temp.patch_fn('app._agent_follow_ups(timestamptz)'::regprocedure, $o$g.since > p_now - interval '30 days')$o$, $n$g.since > p_now - interval '30 days' and app._mail_holder(o.email) is null)$n$);
revoke all on function app._mail_holder(text), app._mail_release(timestamptz), app._agent_follow_ok(app.lead), app._agent_follow_ok_lead(app.lead) from public, anon, authenticated, service_role;

update app.schema_marker set version = 268, applied_at = now();
