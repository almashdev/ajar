-- 0229 The live chat answers with items as cards, and keeps what a visitor liked or turned down (REQ-136; kit sql/chat-cards.sql.tmpl).
-- Only an item this chat was shown can be kept, under the name that was shown.

create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create table app.chat_taste (
  conversation_id uuid not null references app.chat_conversation (id) on delete cascade,
  item_id         text not null check (char_length(item_id) between 1 and 120),
  name            text not null check (char_length(name) between 1 and 120),
  liked           boolean not null,
  at              timestamptz not null default now(),
  primary key (conversation_id, item_id)
);
alter table app.chat_taste enable row level security;
revoke all on app.chat_taste from public, anon, authenticated;
grant select on app.chat_taste to service_role;

create function app.chat_tastes_json(p_conv uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('liked', coalesce(jsonb_agg(item_id order by at) filter (where liked), '[]'::jsonb),
                            'passed', coalesce(jsonb_agg(item_id order by at) filter (where not liked), '[]'::jsonb))
    from app.chat_taste where conversation_id = p_conv $$;

-- p: item (the card's id; without it only the answer), liked (true, false, or null to take it back)
create function app.chat_taste_set(p_token text, p jsonb default '{}'::jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.chat_conversation; v_item text := nullif(p ->> 'item', ''); v_name text;
begin
  select * into c from app.chat_conversation where token = p_token;
  if c.id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if v_item is not null then
    if not app.rate_check('chat_taste:' || c.id::text, 120, '10 minutes') then return jsonb_build_object('ok', false, 'error', 'rate'); end if;
    if jsonb_typeof(p -> 'liked') is distinct from 'boolean' then
      delete from app.chat_taste where conversation_id = c.id and item_id = v_item;
    else
      select x ->> 'name' into v_name from app.chat_message m, jsonb_array_elements(case when jsonb_typeof(m.meta #> '{ui,cards}') = 'array' then m.meta #> '{ui,cards}' else '[]'::jsonb end) x
       where m.conversation_id = c.id and m.sender = 'ai' and x ->> 'id' = v_item order by m.id desc limit 1;
      if v_name is null then return jsonb_build_object('ok', false, 'error', 'item'); end if;
      insert into app.chat_taste (conversation_id, item_id, name, liked) values (c.id, v_item, left(v_name, 120), (p ->> 'liked')::boolean)
      on conflict (conversation_id, item_id) do update set liked = excluded.liked, name = excluded.name, at = now();
    end if;
    perform app.live_bump(array['messages']);
  end if;
  return jsonb_build_object('ok', true) || app.chat_tastes_json(c.id);
end $$;

revoke all on function app.chat_tastes_json(uuid), app.chat_taste_set(text, jsonb) from public, anon, authenticated;
grant execute on function app.chat_tastes_json(uuid), app.chat_taste_set(text, jsonb) to service_role;

select pg_temp.patch_fn('app.chat_messages_json(uuid, bigint, boolean)'::regprocedure,
  $old$'sender', m.sender, 'body', m.body,$old$, $new$'sender', m.sender, 'body', m.body, 'ui', m.meta -> 'ui',$new$);
select pg_temp.patch_fn('app.chat_visitor_message(text, text)'::regprocedure,
  $old$    'name', c.name, 'email', c.email,$old$,
  $new$    'tastes', app.chat_tastes_json(c.id), 'name', c.name, 'email', c.email,$new$);
select pg_temp.patch_fn('app.chat_thread(uuid, jsonb)'::regprocedure,
  $old$'item', c.item, 'lead_ref', c.lead_ref,$old$,
  $new$'item', c.item, 'email_stopped', exists (select 1 from app.email_suppression s where s.address = lower(c.email) and s.reason in ('bounce', 'complaint')), 'tastes', (select coalesce(jsonb_agg(jsonb_build_object('name', t.name, 'liked', t.liked) order by t.at desc), '[]'::jsonb) from app.chat_taste t where t.conversation_id = c.id), 'lead_ref', c.lead_ref,$new$);

-- One email leaves once: the minute job and a form in the same second both read the waiting emails and could send one twice.
-- A run now takes its rows (claimed_at). A row it could not send is free again after five minutes. send_after stays, so the
-- alerts about late mail still see it.
alter table app.notification_outbox add column claimed_at timestamptz;
alter function app.api_outbox_due(jsonb) volatile;
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $old$
  select jsonb_build_object(
    'rows'$old$,
  $new$
  with due_now as (select id from app.notification_outbox where status = 'queued' and send_after <= now() and (template is distinct from 'business_claim_invite' or coalesce(app.setting_bool('sourced_claim_email_on'), false) and (created_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date) and (claimed_at is null or claimed_at < now() - interval '5 minutes') order by send_after limit least(coalesce((p ->> 'limit')::integer, 20), 50) for update skip locked),
       taken as (update app.notification_outbox o set claimed_at = now() from due_now d where o.id = d.id returning o.id)
  select jsonb_build_object(
    'rows'$new$);
select pg_temp.patch_fn('app.api_outbox_due(jsonb)'::regprocedure, $old$from (select * from app.notification_outbox where status = 'queued' and send_after <= now() and (template is distinct from 'business_claim_invite' or coalesce(app.setting_bool('sourced_claim_email_on'), false) and (created_at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date) order by send_after limit least(coalesce((p ->> 'limit')::integer, 20), 50)) q)$old$,
  $new$from (select * from app.notification_outbox where id in (select id from taken) order by send_after) q)$new$);

update app.schema_marker set version = 229, applied_at = now();
