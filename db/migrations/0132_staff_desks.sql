-- 0132 REQ-031: the staff desks after the Dec 24 walk through every role.
-- 1. app.door_role: which roles read or change which desk, checked by the door itself. Until now the menu hid a desk (Wallets,
--    Currencies, ID checks and more) while its read still answered any staff member. src/features/staff/menu.ts holds the same
--    rule for the menu; src/features/staff/menu.test.ts compares the two.
-- 2. The audit log keeps changes and sign-ins, not what a person has already read or a form they have not sent.
-- 3. The numbers in the menu and on Today agree with the desk they open, and a snoozed to-do is gone until its day.
-- 4. Setup lists only what is still open: finished and dropped steps are closed, and the site ticks a step itself when its key is there.
-- Test: db/tests/99_staff_desks.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. roles of a desk; Admin is never listed because Admin opens everything
create table app.door_role (
  name text primary key check (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  roles text[] not null check (roles <@ array['support', 'trust_safety', 'finance', 'marketing'])
);
alter table app.door_role enable row level security;
revoke all on app.door_role from public, anon, authenticated, service_role;
insert into app.door_role (name, roles) values
  ('unanswered', '{support,trust_safety}'), ('inbox', '{support,trust_safety}'),
  ('requests', '{support,trust_safety,finance}'), ('request', '{support,trust_safety,finance}'), ('request_more', '{support,trust_safety,finance}'), ('order_note', '{support,trust_safety,finance}'),
  ('live', '{support,trust_safety}'), ('availability', '{support,trust_safety,marketing}'),
  ('book_search', '{support,marketing}'), ('drafts', '{support,marketing}'), ('holds', '{support,marketing}'), ('draft_save', '{support,marketing}'), ('draft_close', '{support,marketing}'), ('quotes', '{support,marketing}'),
  ('claims', '{support,trust_safety,finance}'), ('claim', '{support,trust_safety,finance}'), ('id_checks', '{support,trust_safety}'),
  ('data_checks', '{support,trust_safety,finance}'), ('data_check_answer', '{support,trust_safety,finance}'), ('data_check_remind', '{support,trust_safety,finance}'), ('privacy', '{support}'), ('checklists', '{trust_safety}'), ('reviews', '{support,trust_safety}'),
  ('accounts', '{support,trust_safety,finance}'), ('account', '{support,trust_safety,finance}'), ('listings', '{support,trust_safety,marketing}'), ('listers', '{support,trust_safety}'),
  ('catalog', '{support,marketing}'), ('stores', '{support,trust_safety,marketing}'), ('sourcing', '{support,marketing}'),
  ('deposits', '{support,trust_safety,finance}'), ('companies', '{support,finance}'), ('sales', '{support,finance}'), ('wallet', '{finance}'),
  ('fee_preview', '{support,finance}'), ('rental_rules', '{support,finance}'), ('plans', '{finance,marketing}'), ('currencies', '{finance}'),
  ('leads', '{support,marketing}'), ('lead', '{support,marketing}'), ('lead_assign', '{support,marketing}'), ('lead_status', '{support,marketing}'), ('lead_note', '{support,marketing}'),
  ('visitors', '{support,marketing}'), ('sponsored', '{trust_safety,finance,marketing}'), ('collections', '{marketing}'), ('price_rules', '{marketing}'),
  ('activity', '{support,trust_safety,finance}'), ('checkout_steps', '{}');

-- 2. what a person has read, and a form they keep to finish later, are not changes to the business
create function app.audit_skips(p_name text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select p_name in ('release_seen_mark', 'alert_read', 'draft_save', 'draft_close') $$;
revoke all on function app.audit_skips(text) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.door(uuid,text,text,text,jsonb)'::regprocedure, $o$  perform app.door_area_check(p_staff, v_name, v_write, v_owner);
  if v_write then$o$, $n$  if v_role <> 'admin' and exists (select 1 from app.door_role r where r.name = v_name and not v_role = any (r.roles)) then raise exception 'Your role cannot do this.' using errcode = '42501'; end if;
  perform app.door_area_check(p_staff, v_name, v_write, v_owner);
  if v_write and not app.audit_skips(v_name) then$n$);
-- one line for one act: the door's own line is left out when the action wrote its own, fuller one in the same moment
create or replace function app.d_audit(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'actor', coalesce((select name from app.staff s where s.id::text = a.actor), (select name from app.account c where c.id::text = regexp_replace(a.actor, '^(account|member):', '')), a.actor),
      'member', a.actor ~ '^(account|member):', 'action', action, 'subject', subject, 'target', coalesce(detail ->> 'target', (select f.request_id::text from app.refund_ask f where a.action like 'refund.%' and f.id::text = a.subject)), 'via', detail ->> 'via',
      'facts', (select coalesce(jsonb_object_agg(k, left(detail ->> k, 160)), '{}'::jsonb) from unnest(array['number', 'name', 'title', 'label', 'amount_cents', 'reason', 'from', 'to', 'role', 'area', 'level', 'on']) k where detail ->> k is not null)
        || case when a.action like 'refund.%' then (select coalesce(jsonb_object_agg('number', q.number), '{}'::jsonb) from app.refund_ask f join app.rent_request q on q.id = f.request_id where f.id::text = a.subject)
             when a.action like 'claim.%' then (select coalesce(jsonb_object_agg('number', q.number), '{}'::jsonb) from app.claim c join app.rent_request q on q.id = c.request_id where c.id::text = a.subject) else '{}'::jsonb end) order by at desc, id desc), '[]'::jsonb)
  from (select a.* from app.audit_log a
         where not (a.action like '%\_do' and (app.audit_skips(replace(coalesce(a.subject, ''), '.', '_'))
             or exists (select 1 from app.audit_log b where b.at = a.at and b.actor = a.actor and b.id <> a.id and b.action not like '%\_do')))
           and (coalesce(p ->> 'who', '') = '' or a.actor = p ->> 'who')
         order by a.at desc, a.id desc limit 300) a $$;
-- the Waiting tab: a request the lister has not answered, or that waits for the renter's answer
select pg_temp.patch_fn('app.d_requests(jsonb)'::regprocedure, $o$r.status = p ->> 'status'$o$, $n$(r.status = p ->> 'status' or (p ->> 'status' = 'waiting' and r.status in ('new', 'needs_info')))$n$);

-- a deposit hold stays while a claim on the rental is open: letting it go would leave nothing to collect from
select pg_temp.patch_fn('app.d_deposit_release(jsonb)'::regprocedure, $o$  return jsonb_build_object('id', v.id$o$, $n$  if exists (select 1 from app.claim c where c.request_id = v.id and c.status in ('open', 'approved')) then raise exception 'A claim on this rental is still open. Decide or collect it first; the deposit waits for it.' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', v.id$n$);
-- Money: a payout is ready when the lister's bank account is verified (Airwallex, 0104), and the open card disputes have their own list
create function app.dispute_is_open(p_status text) returns boolean language sql immutable set search_path = app, pg_temp as $$ select p_status !~* '(won|lost|closed|refunded|accepted|resolved|expired)' $$;
revoke all on function app.dispute_is_open(text) from public, anon, authenticated, service_role;
select pg_temp.patch_fn('app.d_money(jsonb)'::regprocedure, $o$coalesce((select payouts_enabled from app.connect_account c where c.party_id = o.party_id), false)$o$, $n$app.payout_bank_of(o.party_id) is not null$n$);
select pg_temp.patch_fn('app.d_money(jsonb)'::regprocedure, $o$    'totals', jsonb_build_object($o$, $n$    'disputes', (select coalesce(jsonb_agg(jsonb_build_object('id', d.dispute_id, 'reference', y.reference, 'request_id', q.id, 'amount_cents', d.amount_cents, 'reason', d.reason, 'due_at', d.evidence_due_at, 'updated_at', d.updated_at) order by d.evidence_due_at nulls last), '[]'::jsonb)
      from app.payment_dispute d left join app.payment y on y.id = d.payment_id left join app.rent_request q on q.number = y.reference where app.dispute_is_open(d.status) and (p ->> 'reference' is null or y.reference = p ->> 'reference')),
    'totals', jsonb_build_object($n$);

-- 3. the same rule on Today, in the menu and on the desks
create or replace function app.d_todos(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'detail', detail, 'kind', kind, 'priority', priority, 'due', due, 'url', url, 'role', role, 'created_at', created_at, 'snoozed_until', snoozed_until, 'assignee_id', assignee_staff_id,
      'assignee', (select name from app.staff s where s.id = t.assignee_staff_id)) order by priority, created_at desc), '[]'::jsonb)
  from (select * from app.todo where done_at is null and (snoozed_until is null or snoozed_until < now()) order by priority, created_at desc limit 300) t $$;
create or replace function app.d_overview(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  with t as (select (now() at time zone 'America/Toronto')::date as d)
  select jsonb_build_object('perms', case when coalesce((select owner from app.staff where id = app.me()), false) then '{}'::jsonb else app.staff_perms(app.me()) end,
    'requests_new', (select count(*) from app.rent_request where status in ('new', 'needs_info')),
    'requests_accepted', (select count(*) from app.rent_request where status = 'accepted'),
    'listings_review', (select count(*) from app.listing where status = 'review'),
    'listers_pending', (select count(*) from app.account where lister_status = 'pending'),
    'leads_new', (select count(*) from app.lead where status = 'new' and app.lead_seen(owner_id)),
    -- an Admin sees every to-do; the others their role's, their own and the ones for anyone
    'todos_open', (select count(*) from app.todo where done_at is null and (snoozed_until is null or snoozed_until < now()) and (app.role_in('admin') or role is null or app.role_in(role) or assignee_staff_id = app.me())),
    'alerts_unread', (select count(*) from app.alert where staff_id = app.me() and read_at is null),
    'listings_live', (select count(*) from app.listing where status = 'published'),
    'accounts_7d', (select count(*) from app.account where created_at > now() - interval '7 days'),
    'visitors_24h', (select count(distinct visitor) from app.visitor_signal where at > now() - interval '1 day'),
    'owner_steps_open', (select count(*) from app.owner_step where done_at is null))
  || jsonb_build_object(
    'late', (select count(*) from app.rent_request, t where status = 'active' and end_date < t.d),
    'pickups', (select count(*) from app.rent_request, t where status = 'confirmed' and start_date between t.d and t.d + 1),
    'returns_today', (select count(*) from app.rent_request, t where status = 'active' and end_date = t.d),
    'claims_open', (select count(*) from app.claim where status in ('open', 'approved')),
    'claims_collect', (select count(*) from app.claim where status = 'approved'),
    'ids_waiting', (select count(*) from app.id_check where status = 'pending'),
    'chats_waiting', (select count(*) from app.chat_conversation where status = 'waiting'),
    'messages_waiting', (select count(*) from jsonb_array_elements(app.d_unanswered('{}')) u where u ->> 'kind' = 'message'),
    'privacy_open', (select count(*) from app.privacy_request where status = 'open'),
    'companies_waiting', (select count(*) from app.company where status = 'pending'),
    'refunds_waiting', (select count(*) from app.refund_ask where status = 'waiting' and request_id is not null),
    'deposits_ready', (select count(*) from jsonb_array_elements(app.d_deposits('{}')) x where (x ->> 'ready')::boolean and (x ->> 'open_claims')::integer = 0),
    'disputes_open', (select count(*) from app.payment_dispute where app.dispute_is_open(status)),
    'payouts_waiting', case when app.role_in('admin') then (select count(*) from app.payout_bank where is_current and verified_at is null) + jsonb_array_length(app.payouts_awaiting_approval()) else 0 end) $$;

-- 4. Setup
insert into app.owner_step (code, title, how, sort) values
  ('airwallex', 'Turn on card payments (Airwallex)', 'airwallex.com, signed in to the Almash account: Settings, Developer, API keys, Create restricted API key named Ajar. Then Developer, Webhooks, Add webhook with the address https://ajar.rent/api/webhooks/airwallex and every payment_intent event. The client id, the key and the webhook secret go in the server env file. Until then renters pay by Interac e-Transfer.', 10),
  ('bing', 'Add ajar.rent to Bing', 'bing.com/webmasters, signed in with the shared Google account: Add site, Import from Google Search Console, Allow, choose ajar.rent, Import.', 60),
  ('apple_business', 'Add Ajar to Apple Business Connect', 'businessconnect.apple.com, signed in with the Almash Apple account: Add a brand, type Ajar and ajar.rent, then Verify. Apple Mail can then show the Ajar logo.', 70),
  ('social_accounts', 'Open the Instagram, Facebook and TikTok accounts', 'business.facebook.com: Create an Instagram account and a Facebook page with hello@ajar.rent. Then tiktok.com, Sign up, with the same address. Send the names in the project chat so the social plan can link to them.', 80)
on conflict (code) do nothing;
update app.owner_step set done_at = coalesce(done_at, now()) where code in ('github_repo', 'deploy_key', 'server_env', 'dns', 'hub_keys', 'email_ses');
update app.owner_step set done_at = coalesce(done_at, now()), title = 'Resend is not used', how = 'All email goes through Amazon SES.' where code = 'email_resend';
update app.owner_step set done_at = coalesce(done_at, now()), title = 'Stripe is not used', how = 'Cards run on Airwallex.' where code = 'stripe';
update app.owner_step set sort = 20, title = 'Bot check on the public forms', how = 'dash.cloudflare.com, Turnstile, Add widget: name Ajar, hostname ajar.rent, Create. The site key and the secret go in the server env file.' where code = 'turnstile';
update app.owner_step set sort = 30, how = 'Staff portal, Growth, Search Console: press Connect Search Console, choose the shared Google account of the Almash business and press Allow.' where code = 'search_console';
update app.owner_step set sort = 40, title = 'Tell search engines about changed pages (IndexNow)', how = 'A 32 character key named INDEXNOW_KEY in the server env file. Claude can write it: ask in the project chat.' where code = 'indexnow';
update app.owner_step set sort = 50, title = 'Show the shared phone number', how = 'Admin, Settings: find Shared phone number, type it like +14165550100 and press Save. Call us and Text us then show on the site.' where code = 'shared_line';
update app.owner_step set sort = 55, title = 'Canadian address suggestions', how = 'github.com, almashdev/ajar, Actions, Addresses, Run workflow (Ontario first). Until then listers type the pickup address by hand.' where code = 'addresses';
update app.owner_step set sort = 58, title = 'Have a lawyer read the rental terms', how = 'Admin, Rental terms shows the text every renter signs. Send it to your lawyer, then press Mark done here.' where code = 'rental_terms';
update app.owner_step set sort = 90, title = 'Apple Developer account for the iPhone app', how = 'developer.apple.com, Account, signed in as Almash Corp: Membership details, copy the Team ID. Then appstoreconnect.apple.com, Users and Access, Integrations, Generate API key. Both go in the GitHub secrets named in docs/apps/publish.md.' where code = 'apple_developer';
update app.owner_step set sort = 91, title = 'Google Play for the Android app', how = 'play.google.com/console, signed in as Almash Corp: Create app, name Ajar, package rent.ajar.app. After the first build: Setup, App signing, copy the SHA-256 fingerprint.' where code = 'google_play';
update app.owner_step set sort = 92, title = 'Phone alerts (Firebase)', how = 'console.firebase.google.com: Add project, name Ajar. Then Project settings, Service accounts, Generate new private key. The file goes in the server env file as FCM_SERVICE_ACCOUNT.' where code = 'firebase';

-- the site says which steps its own settings already prove (keys present on the server); the tick reports them
create function app.api_owner_steps_seen(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare n integer;
begin
  update app.owner_step o set done_at = case when (s.value)::boolean then now() end
    from jsonb_each_text(coalesce(p -> 'state', '{}'::jsonb)) s
   where o.code = s.key and s.value in ('true', 'false') and (o.done_at is not null) is distinct from (s.value)::boolean;
  get diagnostics n = row_count;
  update app.owner_step set done_at = now() where code = 'shared_line' and done_at is null and coalesce((select value #>> '{}' from app.setting where key = 'shared_line_e164'), '') <> '';
  update app.owner_step set done_at = now() where code = 'addresses' and done_at is null and (select count(*) from (select 1 from app.ca_address limit 10000) x) >= 10000;
  update app.owner_step set done_at = now() where code = 'search_console' and done_at is null and exists (select 1 from app.gsc_link where status = 'connected');
  return jsonb_build_object('changed', n);
end $$;
revoke all on function app.api_owner_steps_seen(jsonb) from public, anon, authenticated, service_role;
insert into app.api_allow (name) values ('owner_steps_seen');

-- Live chat is Support and Admin work, as the menu says: a visitor's email and words are not for every role.
create or replace function app.chat_staff_ok(p_by uuid) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.staff s where s.id = p_by and s.active and s.role in ('support', 'admin')) $$;

update app.ledger_account set name = 'Card processor balance' where name = 'Stripe balance';
update app.schema_marker set version = 132, applied_at = now();
