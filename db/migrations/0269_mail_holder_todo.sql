-- 0269_mail_holder_todo: the colleague who has an hour to answer an email sees a To do, and only a lead that is still theirs is freed (platform REQ-142, REQ-145).
-- Corrects 0268. See docs/changes/0269_mail_holder_todo.md.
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


-- the colleague has the lead, and a To do says so
create function app._mail_hold(p_lead uuid, p_email text) returns text language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v uuid := app._mail_holder(p_email);
begin
  if v is null then return null; end if;
  update app.lead set owner_id = v where id = p_lead and owner_id is null;
  if not found then return null; end if;
  perform app._agent_handback(jsonb_populate_record(null::app.agent_item, jsonb_build_object('role', 'support', 'number', 'An email', 'source', 'inbox', 'source_ref', 'lead:' || p_lead, 'priority', 1,
    'title', 'somebody a colleague talks to wrote. Without an answer in an hour an agent answers', 'outcome', 'Somebody a colleague already talks to wrote an email. Without an answer in an hour an agent answers it.')));
  update app.todo set assignee_staff_id = v where done_at is null and source = 'agent_handback:support:lead:' || p_lead;
  return 'held:' || replace(v::text, '-', '');
end $$;
select pg_temp.patch_fn('app._mail_desk(text,jsonb)'::regprocedure, $o$  update app.lead l set owner_id = app._mail_holder(m.from_address) where l.id = m.lead_id and l.owner_id is null and app._mail_holder(m.from_address) is not null;
  update app.inbound_mail set why = case when found then 'held' end, lead_id = m.lead_id, $o$, $n$  update app.inbound_mail set why = app._mail_hold(m.lead_id, m.from_address), lead_id = m.lead_id, $n$);
-- nobody waits for a colleague who is away: after an hour without an answer the lead is free again. It stays where it is when somebody else took it, or when a
-- colleague answered this person on an older lead. The To do is done when the lead is answered or free
create or replace function app._mail_release(p_now timestamptz default now()) returns integer language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare m record; v_n integer := 0;
begin
  for m in select x.id, x.lead_id, x.created_at, substr(x.why, 6) as holder, l.owner_id, lower(l.email) as email, l.status <> 'new' or l.last_contact_at is not null or l.claim_until is not null as answered
             from app.inbound_mail x join app.lead l on l.id = x.lead_id where x.why like 'held%' loop
    m.answered := m.answered or exists (select 1 from app.lead o where o.id <> m.lead_id and lower(o.email) = m.email and o.last_contact_at > m.created_at and o.owner_id is not null and not exists (select 1 from app.agent_role g where g.staff_id = o.owner_id));
    continue when not m.answered and m.created_at >= p_now - interval '1 hour';
    update app.inbound_mail set why = null where id = m.id;
    update app.todo set done_at = now() where done_at is null and source = 'agent_handback:support:lead:' || m.lead_id;
    if not m.answered and replace(m.owner_id::text, '-', '') = coalesce(nullif(m.holder, ''), replace(m.owner_id::text, '-', '')) then
      update app.lead l set owner_id = null where l.id = m.lead_id and l.owner_id = m.owner_id and l.status = 'new' and l.last_contact_at is null and not (l.claim_until is not null);
      if found then v_n := v_n + 1; end if;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function app._mail_hold(uuid, text), app._mail_release(timestamptz) from public, anon, authenticated, service_role;

update app.schema_marker set version = 269, applied_at = now();
