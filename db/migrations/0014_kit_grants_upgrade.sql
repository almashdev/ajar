-- from @almash/kit src/sql/upgrade-grants.sql.tmpl (kit 0.1.1, see packages/kit/VENDORED_FROM): the server role gets its grants on
-- purpose, functions fix their search_path, the audit log refuses TRUNCATE, foreign keys get indexes. Then the same for
-- Ajar's own objects: the server role calls functions only and reads or writes no Ajar table directly.
grant usage on schema app to service_role;

do $$
declare
  f text; t text; v_path text; v_grant text;
begin
  -- functions: search_path, no browser role, the server role on purpose
  foreach f in array array[
    'app.sso_jti_remember(text, timestamptz)', 'app.rate_limit(text, integer, interval)', 'app.rate_check(text, integer, text)',
    'app.rate_limit_purge()', 'app.live_bump(text[])', 'app.door(uuid, text, text, text, jsonb)',
    'app.phone_thread_for(text)', 'app.phone_keyword(text, boolean)', 'app.gsc_token_set(text)', 'app.gsc_token()'] loop
    continue when to_regprocedure(f) is null;
    v_path := case when f like 'app.door(%' then 'app, public, pg_temp' when f like 'app.gsc_%' then 'public, app, pg_temp' else 'app, pg_temp' end;
    execute format('alter function %s set search_path = %s', f, v_path);
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  if to_regprocedure('app.audit_log_no_change()') is not null then
    alter function app.audit_log_no_change() set search_path = '';
    revoke all on function app.audit_log_no_change() from public, anon, authenticated;
    if not exists (select 1 from pg_trigger where tgrelid = 'app.audit_log'::regclass and tgname = 'audit_log_no_truncate') then
      create trigger audit_log_no_truncate before truncate on app.audit_log for each statement execute function app.audit_log_no_change();
    end if;
  end if;

  -- tables: nothing for the browser roles; the server role reads and writes, reads only where a function or a migration
  -- does the writing, and never changes the audit log
  foreach t in array array[
    'schema_marker', 'staff', 'revoked_sessions', 'sso_jti', 'local_admin', 'audit_log', 'notification_outbox', 'email_suppression', 'rate_limit_hits', 'live_topic',
    'visitor_signal', 'lead', 'alert', 'alert_prefs', 'alert_rule', 'todo', 'activity',
    'brand', 'call_script', 'phone_thread', 'phone_call', 'phone_message', 'phone_note', 'contact_consent',
    'gsc_link', 'gsc_page_totals', 'gsc_page_queries', 'gsc_url_inspection', 'gsc_rewrite_queue'] loop
    continue when to_regclass('app.' || t) is null;
    v_grant := case when t in ('schema_marker', 'sso_jti', 'rate_limit_hits', 'live_topic') then 'select'
                    when t = 'audit_log' then 'select, insert'
                    else 'select, insert, update, delete' end;
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant %s on app.%I to service_role', v_grant, t);
  end loop;
end $$;

-- foreign key indexes (signals, alerts, telephony)
do $$
declare r record;
begin
  for r in select * from (values
    ('lead_owner', 'lead', 'owner_id'), ('alert_staff', 'alert', 'staff_id'),
    ('phone_thread_tagged_brand', 'phone_thread', 'tagged_brand'),
    ('phone_call_thread', 'phone_call', 'thread_id, started_at desc'), ('phone_call_answered_by', 'phone_call', 'answered_by'), ('phone_call_matched_brand', 'phone_call', 'matched_brand'),
    ('phone_message_sent_by', 'phone_message', 'sent_by'),
    ('phone_note_thread', 'phone_note', 'thread_id, at desc'), ('phone_note_brand', 'phone_note', 'brand_id'), ('phone_note_author', 'phone_note', 'author'), ('phone_note_from_call', 'phone_note', 'from_call'),
    ('contact_consent_brand', 'contact_consent', 'brand_id'), ('visitor_signal_brand', 'visitor_signal', 'brand_id')
  ) v(idx, tbl, cols) loop
    continue when to_regclass('app.' || r.tbl) is null;
    continue when r.idx = 'visitor_signal_brand' and not exists (select 1 from pg_attribute where attrelid = 'app.visitor_signal'::regclass and attname = 'brand_id' and not attisdropped);
    execute format('create index if not exists %I on app.%I (%s)', r.idx, r.tbl, r.cols);
  end loop;
end $$;

-- Ajar's own tables and functions.
do $$
declare r record;
begin
  -- every SECURITY DEFINER function in app: pg_temp last on the search_path, nothing for the browser roles
  for r in select p.oid::regprocedure as f, (select c from unnest(p.proconfig) c where c like 'search_path=%') as sp
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.prosecdef loop
    if r.sp is not null and r.sp not like '%pg_temp%' then execute format('alter function %s set search_path = %s, pg_temp', r.f, substr(r.sp, 13)); end if;
  end loop;
  -- the server role works through app.api and app.door (both run as the owner): no direct access to Ajar's tables
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'app' and c.relkind in ('r', 'v')
           and c.relname in ('setting', 'category', 'place', 'copy', 'owner_step', 'account', 'account_session', 'account_token', 'lister_field', 'listing', 'listing_photo', 'indexnow_queue',
                             'rent_request', 'rent_request_message', 'lead_note', 'game_prize', 'game_play', 'promo_code', 'idempotency', 'v_request_for_lister', 'v_request_for_renter') loop
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', r.relname);
  end loop;
end $$;
revoke all on all sequences in schema app from public, anon, authenticated, service_role;
revoke all on all functions in schema app from public, anon, authenticated;
grant execute on all functions in schema app to service_role;
-- foreign key indexes on Ajar's tables
create index if not exists account_place on app.account (place_id);
create index if not exists listing_category on app.listing (category_id);
create index if not exists rent_request_assignee on app.rent_request (assignee_staff_id);
create index if not exists rent_request_message_author on app.rent_request_message (author);
create index if not exists lead_account on app.lead (account_id);
create index if not exists lead_note_author on app.lead_note (author);
create index if not exists todo_assignee on app.todo (assignee_staff_id);
create index if not exists game_play_prize on app.game_play (prize_id);
create index if not exists game_play_lead on app.game_play (lead_id);
-- Apply buttons on the careers page now come from the central feed (apply_url); the old setting goes.
delete from app.setting where key = 'careers_apply_base';
update app.schema_marker set version = 14, applied_at = now();
