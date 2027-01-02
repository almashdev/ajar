-- 0299 Documents to sign are chased, two days between two offers, and a held deposit used on an invoice (almash REQ-150).
-- Documents and greetings are the kit's (sign-docs-chase, greeting-partners). Nothing is switched on: greetings and offers keep their switches.
-- The deposit: a draft invoice for a rental keeps the held deposit, the day it is sent the part it needs is collected once, and the bank lets
-- the rest go. The database decides the amount and whether it may happen; the server only asks the card processor.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz_deposit_invoice.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================== documents to sign are chased
create function app.sign_doc_todo_over(p_id uuid, p_title text) returns void language sql security definer set search_path = app, pg_temp as $$
  update app.todo set done_at = now() where subject = 'sign_doc:' || p_id and title = p_title and done_at is null $$;
-- A document to sign is chased until it is signed, without a person (reference platform REQ-1565). After sign-docs.sql.tmpl.
-- The tick calls signDocs.chase() once a day, in the morning.
--   * Each signer who has not signed gets a reminder 2, 5 and 10 days after the first email. A reminder a person sent counts as
--     one of them. A link that ended starts again with the reminder.
--   * An email that did not go out (told_at is empty on a sent document) is tried again on the next three runs.
--   * Four days after the last reminder, or when no email gets through, the desk gets one To do to call them. It closes when
--     they sign or delete their account, and when the document is withdrawn or opened again.
--   * A document sent more than 45 days ago is left alone: a person decides about it.
-- THE BUSINESS WRITES ONE FUNCTION FIRST, above this text:
--   app.sign_doc_todo_over(p_id uuid, p_title text) returns void     closes the open To do of this document with this title, the
--                                                                   other half of app.sign_doc_todo
alter table app.sign_doc_signer add column call_on timestamptz, add column chase_tries smallint not null default 0;
create function app.sign_doc_call_title(p_name text, p_number text) returns text language sql immutable set search_path = app, pg_temp as $$
  select left('Call ' || p_name, 150) || ': ' || p_number || ' is not signed yet' $$;
create function app.sign_doc_call_over() returns trigger language plpgsql set search_path = app, pg_temp as $$
begin
  if tg_table_name = 'sign_doc_signer' then
    if new.call_on is not null and (new.signed_at is not null and old.signed_at is null or new.name <> old.name) then perform app.sign_doc_todo_over(d.id, app.sign_doc_call_title(old.name, d.number)) from app.sign_doc d where d.id = new.doc_id; end if;
  elsif old.status = 'sent' and new.status in ('withdrawn', 'draft') then
    perform app.sign_doc_todo_over(new.id, app.sign_doc_call_title(s.name, new.number)) from app.sign_doc_signer s where s.doc_id = new.id and s.call_on is not null;
    update app.sign_doc_signer set call_on = null, chase_tries = 0 where doc_id = new.id and signed_at is null and (call_on is not null or chase_tries > 0);
  end if;
  return null;
end $$;
create trigger sign_doc_call_over after update of signed_at, name on app.sign_doc_signer for each row execute function app.sign_doc_call_over();
create trigger sign_doc_call_over after update of status on app.sign_doc for each row execute function app.sign_doc_call_over();

create function app.sign_docs_chase(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r record; d app.sign_doc; v jsonb := '[]'; v_today date := (p_now at time zone 'America/Toronto')::date;
begin
  for r in select s.id, s.name, s.told_at, s.told_count, s.call_on, s.chase_tries as tries, x.id as doc, x.sent_at, x.number, x.desk,
             v_today - (s.told_at at time zone 'America/Toronto')::date as days
             from app.sign_doc_signer s join app.sign_doc x on x.id = s.doc_id
            where x.status = 'sent' and s.signed_at is null and s.email <> 'deleted@example.test' and x.sent_at > p_now - interval '45 days'
            order by x.sent_at, s.place for update of x, s skip locked loop
    if (r.told_at is null and r.tries < 3) or (r.told_at is not null and r.told_count < 4 and r.days >= case r.told_count when 1 then 2 when 2 then 3 else 5 end) then
      select * into d from app.sign_doc where id = r.doc;
      update app.sign_doc_signer set chase_tries = case when r.told_at is null then r.tries + 1 else 0 end where id = r.id;
      v := v || app.sign_doc_tell(d, array[r.id], case when r.told_count = 0 then 'document_to_sign' else 'document_reminder' end, null, 'admin');
      if r.told_count > 0 then perform app.sign_doc_said(d.id, d.number, 'reminder sent by itself', null); end if;
    elsif (r.told_at is null or (r.told_count >= 4 and r.days >= 4)) and r.call_on is null then
      update app.sign_doc_signer set call_on = p_now where id = r.id;
      perform app.sign_doc_todo(r.doc, app.sign_doc_call_title(r.name, r.number), r.desk);
    end if;
  end loop;
  return v;
end $$;
revoke all on function app.sign_docs_chase(timestamptz), app.sign_doc_call_title(text, text), app.sign_doc_call_over(), app.sign_doc_todo_over(uuid, text) from public, anon, authenticated;
revoke all on function app.sign_doc_call_over() from service_role;
grant execute on function app.sign_docs_chase(timestamptz), app.sign_doc_call_title(text, text), app.sign_doc_todo_over(uuid, text) to service_role;
-- once a day, between 9:00 and 12:00 Toronto, whatever the tick does
create function app.sign_docs_morning(p_now timestamptz default now()) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if extract(hour from p_now at time zone 'America/Toronto') not between 9 and 11 or not app.notice_first('sign_docs_chase', (p_now at time zone 'America/Toronto')::date::text, null, p_now) then return '[]'; end if;
  return app.sign_docs_chase(p_now);
end $$;
create function app.api_sign_docs_chase(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$ select app.sign_docs_morning() $$;
revoke all on function app.sign_docs_chase(timestamptz), app.sign_docs_morning(timestamptz), app.api_sign_docs_chase(jsonb), app.sign_doc_call_title(text, text), app.sign_doc_todo_over(uuid, text) from public, anon, authenticated, service_role;

-- ================================================================== two days between two offers, and a greeting for listers
-- the listers we work with now: approved, on the site, not on the team, not about to leave
create function app.greeting_partners() returns table (email text, name text) language sql stable security definer set search_path = app, pg_temp as $$
  select a.email, a.name from app.account a
   where a.lister_status = 'approved' and a.email_verified_at is not null and a.suspended_at is null and a.deleted_at is null and a.fraud_at is null and a.person_only_at is null
     and a.email !~ '@(.+\.)?(example\.(com|net|org)|invalid)$'
     and exists (select 1 from app.listing l where l.account_id = a.id and l.status = 'published')
     and not exists (select 1 from app.staff s where lower(s.email) = a.email)
     and not exists (select 1 from app.account_deletion_request d where d.account_id = a.id and d.status = 'requested') $$;
-- Suppliers are greeted too, and nobody gets two marketing emails within two days (REQ-132; reference platform REQ-1534,
-- REQ-1542 to 1544). After holiday-greetings.sql.tmpl, and after text-stop.sql.tmpl where the business has it. Needs
-- pg_temp.patch_fn (patch-fn.sql.tmpl). No placeholders.
--   * On a holiday each supplier gets the words of the day by itself: no discount, no points and nothing to buy. One who
--     unsubscribed, bounced or texted STOP gets nothing. Somebody who is a customer as well gets the customer's email only.
--   * app.marketing_rested(email): true when no marketing email went, or waits to go, to this address in the last two days. The
--     greeting asks it. EVERY OTHER MARKETING SENDER OF THE BUSINESS ASKS IT TOO, in the same migration: new products, order
--     again, a win-back. An email without a day of its own waits for its turn; it is not dropped.
-- THE BUSINESS WRITES ONE FUNCTION FIRST, above this text (language plpgsql, or sql after its tables):
--   app.greeting_partners() returns table (email text, name text)
--       the suppliers, partner companies or sellers it works with now. Leave out test rows, people on the team, and who left.
-- A business with its own page of email choices patches app.greeting_partner_may to ask it.
-- A business whose emails wait in a table of their own before the outbox patches app.marketing_rested to count those too.
create index if not exists notification_outbox_marketing_to on app.notification_outbox (lower(to_address), created_at desc) where category = 'marketing';
create function app.marketing_rested(p_email text, p_now timestamptz default now()) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select not exists (select 1 from app.notification_outbox o where o.category = 'marketing' and lower(o.to_address) = lower(btrim(p_email))
    and o.status not in ('suppressed', 'failed') and coalesce(o.sent_at, o.created_at) > p_now - interval '2 days') $$;

-- a supplier is greeted because we work together, so no consent to offers is asked; a no of any kind still counts
create function app.greeting_partner_may(p_email text) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p_email is not null and not exists (select 1 from app.email_suppression s where s.address = lower(btrim(p_email)))
     and coalesce((select c.status = 'granted' from app.contact_consent c where lower(btrim(c.email)) = lower(btrim(p_email)) and c.channel = 'email' order by c.at desc, c.id desc limit 1), true) $$;
do $$
begin
  if to_regprocedure('app.email_texted_stop(text)') is not null then
    perform pg_temp.patch_fn('app.greeting_partner_may(text)'::regprocedure, $o$select p_email is not null and$o$, $n$select p_email is not null and not app.email_texted_stop(p_email) and$n$);
  end if;
end $$;

alter table app.greeting_send add column partner boolean not null default false;
select pg_temp.patch_fn('app.greeting_open(timestamptz)'::regprocedure, $o$  return h.code || ': ' || n;$o$, $n$  insert into app.greeting_send (run_id, email, name, partner)
  select distinct on (lower(btrim(p.email))) v_run, lower(btrim(p.email)), left(split_part(btrim(coalesce(p.name, '')), ' ', 1), 60), true
    from app.greeting_partners() p where app.greeting_partner_may(p.email) order by lower(btrim(p.email)), p.name on conflict do nothing;
  return h.code || ': ' || n;$n$);
select pg_temp.patch_fn('app.greeting_next(integer,timestamptz)'::regprocedure, $o$select q.run_id, q.email, q.name, q.points,$o$, $n$select q.run_id, q.email, q.name, q.points, q.partner,$n$);
select pg_temp.patch_fn('app.greeting_next(integer,timestamptz)'::regprocedure, $o$    if not app.greeting_may(w.email) then$o$, $n$    if not w.partner and not app.marketing_rested(w.email, p_now) then
      update app.greeting_send set status = 'skipped', reason = 'another offer went to them in the last two days', at = p_now where run_id = w.run_id and email = w.email;
      continue;
    end if;
    if not (w.partner and app.greeting_partner_may(w.email) or not w.partner and app.greeting_may(w.email)) then$n$);
select pg_temp.patch_fn('app.greeting_next(integer,timestamptz)'::regprocedure, $o$case when w.is_solemn or s.points = 0$o$, $n$case when w.partner or w.is_solemn or s.points = 0$n$);
select pg_temp.patch_fn('app.greeting_next(integer,timestamptz)'::regprocedure, $o$'points', w.points, 'offer', w.offer)$o$, $n$'points', w.points, 'partner', w.partner, 'offer', case when w.partner then '{}'::jsonb else w.offer end)$n$);

revoke all on function app.marketing_rested(text, timestamptz), app.greeting_partner_may(text), app.greeting_partners() from public, anon, authenticated;
grant execute on function app.marketing_rested(text, timestamptz), app.greeting_partner_may(text), app.greeting_partners() to service_role;
revoke all on function app.marketing_rested(text, timestamptz), app.greeting_partner_may(text), app.greeting_partners() from service_role;
-- every job that sends an offer asks it. Who has to wait is taken on a later day: the windows are longer than the two days
select pg_temp.patch_fn('app.offer_mail_may(text, timestamptz)'::regprocedure, $o$app.email_may_send(p_email, 'marketing') and$o$, $n$app.email_may_send(p_email, 'marketing') and app.marketing_rested(p_email, p_now) and$n$);
select pg_temp.patch_fn('app.notice_rounds(timestamptz)'::regprocedure, $o$extract(isodow from v_day) = 4 then$o$, $n$extract(isodow from v_day) between 4 and 6 then$n$);
select pg_temp.patch_fn('app.notice_rounds(timestamptz)'::regprocedure, $o$-- Thursday: what is new within 50 km, when there are two or more$o$, $n$-- Thursday: what is new within 50 km, when there are two or more. Friday and Saturday for who had another offer before$n$);
select pg_temp.patch_fn('app.promo_mail_next(integer, timestamptz)'::regprocedure, $o$m.send_on < v_day - 2$o$, $n$m.send_on < v_day - 4$n$);
select pg_temp.patch_fn('app.promo_mail_next(integer, timestamptz)'::regprocedure, $o$where s.status = 'waiting' and x.status = 'sending' order by$o$, $n$where s.status = 'waiting' and x.status = 'sending' and app.marketing_rested(s.email, p_now) order by$n$);
select pg_temp.patch_fn('app.lead_follow(timestamptz)'::regprocedure, $o$p_now - interval '2 days' and p_now - make_interval(mins => app.lead_opt('finish_minutes'))$o$, $n$p_now - interval '4 days' and p_now - make_interval(mins => app.lead_opt('finish_minutes')) and app.marketing_rested(x.email, p_now)$n$);
select pg_temp.patch_fn('app.lead_follow(timestamptz)'::regprocedure, $o$about an unfinished form, within two days,$o$, $n$about an unfinished form, within four days,$n$);
select pg_temp.patch_fn('app.lead_followups()'::regprocedure, $o$and app.email_may_send(l.email, 'marketing') and$o$, $n$and app.email_may_send(l.email, 'marketing') and app.marketing_rested(l.email) and$n$);
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$where x.status = 'held' and app.invite_block(x) is null$o$, $n$where x.status = 'held' and app.marketing_rested(x.to_email) and app.invite_block(x) is null$n$);

-- ================================================================== a held deposit on an invoice
alter table app.invoice
  add column deposit_request_id uuid references app.rent_request (id),
  add column deposit_cents      bigint not null default 0 check (deposit_cents >= 0),
  add column deposit_payment_id uuid references app.payment (id), -- the hold, from the moment it is collected for this invoice
  add column deposit_asked_at   timestamptz, -- the card processor was asked
  add column deposit_at         timestamptz, -- collected
  add column deposit_told_at    timestamptz,
  add constraint invoice_deposit_within check (deposit_cents <= total_cents),
  add constraint invoice_deposit_rental check ((deposit_request_id is null) = (deposit_cents = 0)),
  add constraint invoice_deposit_taken check (deposit_at is null or deposit_payment_id is not null);
create unique index invoice_deposit_once on app.invoice (deposit_request_id) where status <> 'void';
create index invoice_deposit_request on app.invoice (deposit_request_id);
create index invoice_deposit_payment on app.invoice (deposit_payment_id);

-- the hold of a rental that is in place now
create function app.deposit_held(q app.rent_request) returns app.payment language sql stable security definer set search_path = app, pg_temp as $$
  select y from app.payment y where y.id = q.deposit_payment_id and q.deposit_released_at is null and y.kind = 'hold' and y.status = 'authorized' and (y.capture_before is null or y.capture_before > now()) $$;
-- the draft that keeps the deposit of a rental, or the invoice it was used on
create function app.deposit_invoice(p_request uuid) returns app.invoice language sql stable security definer set search_path = app, pg_temp as $$
  select i from app.invoice i where i.deposit_request_id = p_request order by i.status = 'void', i.created_at desc limit 1 $$;

-- how much of which deposit a draft may use: never more than is held, never more than the invoice. Locks the rental, so two at once are one after the other
create function app.invoice_deposit(p_number text, p_email text, p_total bigint, p_invoice uuid, out request_id uuid, out cents bigint) language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; y app.payment; o app.invoice; v_number text := upper(btrim(left(coalesce(p_number, ''), 40)));
begin
  if v_number = '' then raise exception 'Write the number of the rental whose deposit you use, like AJ-1024.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where number = v_number for update;
  if q.id is null then raise exception 'There is no rental %.', v_number using errcode = 'P0001'; end if;
  if p_email is distinct from (select lower(a.email) from app.account a where a.id = q.renter_id) and p_email is distinct from (select lower(c.billing_email) from app.company c where c.id = q.company_id) then
    raise exception 'The deposit of % belongs to another person. The invoice must go to the email of its renter.', q.number using errcode = 'P0001'; end if;
  select * into o from app.invoice where deposit_request_id = q.id and status <> 'void' and id is distinct from p_invoice;
  if o.id is not null then raise exception 'Invoice % uses the deposit of % already.', o.number, q.number using errcode = 'P0001'; end if;
  y := app.deposit_held(q);
  if y.id is null then
    raise exception '%', case when q.deposit_released_at is not null or exists (select 1 from app.payment x where x.id = q.deposit_payment_id and x.status <> 'authorized') then 'The deposit of ' || q.number || ' was used or given back already.' else 'No deposit is held for ' || q.number || ' now.' end using errcode = 'P0001'; end if;
  if upper(y.currency) <> 'CAD' then raise exception 'This deposit is in %, and an invoice is in Canadian dollars.', upper(y.currency) using errcode = 'P0001'; end if;
  request_id := q.id; cents := least(y.amount_cents, p_total);
end $$;

-- Send pressed on a draft with a deposit: may it be collected now, and how much. The server collects it and says so with invoice_collected
create function app.invoice_deposit_take(i app.invoice) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; y app.payment;
begin
  select * into q from app.rent_request where id = i.deposit_request_id;
  -- collected at the processor, and the answer was lost: it counts, it is not taken again
  select * into y from app.payment where id = i.deposit_payment_id and kind = 'hold' and status = 'succeeded';
  if y.id is null then
    if q.status not in ('closed', 'cancelled') then raise exception 'Rental % is not closed yet. Until then the lister can report damage, and the deposit waits for that.', q.number using errcode = 'P0001'; end if;
    if exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('open', 'approved')) then raise exception 'A claim on % is still open. Decide or collect it first; the deposit waits for it.', q.number using errcode = 'P0001'; end if;
    if i.deposit_asked_at > now() - interval '2 minutes' then raise exception 'The deposit is being collected now. Look again in two minutes.' using errcode = 'P0001'; end if;
    y := app.deposit_held(q);
    if y.id is null then raise exception 'The deposit of % is not held any more. Change the draft: untick the deposit, or cancel the invoice.', q.number using errcode = 'P0001'; end if;
    if y.amount_cents < i.deposit_cents then raise exception 'The deposit of % is lower now. Save the draft again.', q.number using errcode = 'P0001'; end if;
  end if;
  if i.deposit_cents > coalesce(app.setting_int('claim_finance_limit_cents'), 0) and not app.role_in('admin') then raise exception 'This deposit is above the Finance limit: an Admin sends the invoice.' using errcode = 'P0001'; end if;
  update app.invoice set deposit_payment_id = y.id, deposit_asked_at = now(), sent_by = app.me() where id = i.id;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'invoice.deposit', i.id::text, jsonb_build_object('number', i.number, 'rental', q.number, 'amount_cents', i.deposit_cents));
  return jsonb_build_object('ok', true, 'id', i.id, 'collect', jsonb_build_object('intent_id', case when y.status = 'authorized' then y.intent_id end, 'amount_cents', i.deposit_cents));
end $$;

-- The hold was collected: what the books say counts, not what the caller says. Once, however often it is called
create function app.invoice_collected(p_id uuid, p_failed boolean default false) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.invoice; q app.rent_request; y app.payment; v_cents bigint;
begin
  perform 1 from app.rent_request where id = (select deposit_request_id from app.invoice where id = p_id) for update;
  select * into i from app.invoice where id = p_id and status = 'draft' and deposit_payment_id is not null for update;
  if i.id is null then return '[]'; end if;
  select * into y from app.payment where id = i.deposit_payment_id;
  if y.status <> 'succeeded' then
    -- refused: the draft and the hold are as they were
    if p_failed then update app.invoice set deposit_payment_id = null, deposit_asked_at = null where id = i.id; end if;
    return '[]';
  end if;
  v_cents := least(y.captured_cents, i.total_cents);
  update app.invoice set deposit_cents = v_cents, deposit_at = now(), sent_at = now(), status = case when v_cents = total_cents then 'paid' else 'sent' end, paid_at = case when v_cents = total_cents then now() end where id = i.id returning * into i;
  update app.rent_request set deposit_released_at = now() where id = i.deposit_request_id and deposit_payment_id = y.id and deposit_released_at is null;
  select * into q from app.rent_request where id = i.deposit_request_id;
  update app.todo set done_at = now() where subject = 'invoice-deposit:' || i.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (coalesce(i.sent_by::text, 'system'), 'invoice.send', i.id::text, jsonb_build_object('number', i.number, 'amount_cents', i.total_cents, 'deposit_cents', v_cents, 'rental', q.number));
  perform app.act('money', '$' || app.dollars(v_cents) || ' of the deposit of ' || q.number || ' was used for invoice ' || i.number, '/staff/invoices/' || i.id, 'paid', 'invoice', i.id::text);
  perform app.live_bump(array['money', 'requests']);
  return jsonb_build_array(app.invoice_notice(i, false));
end $$;
create function app.invoice_notice(i app.invoice, p_again boolean) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('code', 'invoice_sent', 'to', jsonb_build_array(i.to_email), 'data', jsonb_build_object('first', app.first_name(i.to_name), 'number', i.number, 'total_cents', i.total_cents, 'currency', 'CAD', 'due_on', i.due_on, 'note', i.note,
    'again', p_again, 'overdue', i.due_on < app.toronto_today(), 'path', '/invoice/' || i.view_key) || case when i.deposit_at is null then '{}'::jsonb else jsonb_build_object('deposit_cents', i.deposit_cents, 'left_cents', i.total_cents - i.deposit_cents,
      'rental', (select number from app.rent_request where id = i.deposit_request_id), 'rest_cents', (select y.amount_cents - y.captured_cents from app.payment y where y.id = i.deposit_payment_id)) end) $$;
create function app.api_invoice_collected(p jsonb) returns jsonb language sql security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('notices', app.invoice_collected(app.uuid_of(p, 'id'), coalesce((p ->> 'failed')::boolean, false)), 'collected', exists (select 1 from app.invoice i where i.id = app.uuid_of(p, 'id') and i.deposit_at is not null)) $$;

-- Cancelled, wherever that is pressed: a draft lets the hold be as it was; collected money goes back to the card like every refund, above the limit after an Admin said yes
create function app.invoice_deposit_back() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare y app.payment; q app.rent_request; a app.refund_ask; v_cents bigint; v_ok boolean;
begin
  update app.todo set done_at = now() where subject = 'invoice-deposit:' || new.id and done_at is null;
  select * into y from app.payment where id = new.deposit_payment_id;
  if old.deposit_at is null then
    if y.status = 'succeeded' then raise exception 'The deposit was collected for this invoice. Press Send first, then cancel it.' using errcode = 'P0001'; end if;
    if old.deposit_asked_at > now() - interval '15 minutes' then raise exception 'The deposit is being collected now. Look again in 15 minutes.' using errcode = 'P0001'; end if;
    new.deposit_request_id := null; new.deposit_cents := 0; new.deposit_payment_id := null; new.deposit_asked_at := null;
    return new;
  end if;
  v_cents := least(new.deposit_cents, app.refund_left(y.id));
  if v_cents <= 0 then return new; end if;
  select * into q from app.rent_request where id = new.deposit_request_id;
  v_ok := app.role_in('admin') or v_cents <= coalesce(app.setting_int('refund_admin_above_cents'), 0);
  insert into app.refund_ask (request_id, payment_id, amount_cents, reason, asked_by, status, decided_by, decided_at)
    values (q.id, y.id, v_cents, left('Invoice ' || new.number || ' was cancelled: ' || coalesce(new.void_why, 'no longer needed'), 500), app.me(), case when v_ok then 'approved' else 'waiting' end, case when v_ok then app.me() end, case when v_ok then now() end) returning * into a;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'refund.ask', a.id::text, jsonb_build_object('number', q.number, 'amount_cents', a.amount_cents, 'status', a.status, 'invoice', new.number));
  if not v_ok then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Approve or decline a refund of $' || app.dollars(a.amount_cents) || ' on ' || q.number, 1, 'payment', 'refund_approval', 'admin', '/staff/approvals?on=' || a.id, 'refund:' || a.id) on conflict (subject) where done_at is null do nothing;
    insert into app.alert (staff_id, code, tier, title, body, url, grp) select s.id, 'refund_approval', 'urgent', 'A refund of $' || app.dollars(a.amount_cents) || ' on ' || q.number || ' waits for approval', a.reason, '/staff/approvals?on=' || a.id, 'money'
      from app.staff s where s.active and (s.role = 'admin' or s.owner) and s.id is distinct from app.me();
  end if;
  perform app.live_bump(array['requests', 'approvals']);
  return new;
end $$;
create trigger invoice_deposit_back before update of status on app.invoice for each row when (new.status = 'void' and old.status <> 'void' and old.deposit_request_id is not null) execute function app.invoice_deposit_back();

-- the invoice desk
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$v_why text := btrim(left(coalesce(p ->> 'reason', ''), 300));$o$, $n$v_why text := btrim(left(coalesce(p ->> 'reason', ''), 300)); v_dep record; v_rental uuid; v_cents bigint := 0;$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$    if v_id is null then
      insert into app.invoice (to_name, to_company, to_email, to_address, lines, subtotal_cents, tax_bps, tax_cents, total_cents, due_on, note, created_by)$o$, $n$    if coalesce(p ->> 'use_deposit', '') in ('on', 'true') then
      select * into v_dep from app.invoice_deposit(p ->> 'rental', v_mail, v_sub + v_tax, v_id); v_rental := v_dep.request_id; v_cents := v_dep.cents;
    end if;
    if v_id is not null and exists (select 1 from app.invoice x where x.id = v_id and x.status = 'draft' and (x.deposit_asked_at > now() - interval '15 minutes' or exists (select 1 from app.payment y where y.id = x.deposit_payment_id and y.status = 'succeeded'))) then raise exception 'The deposit is being collected for this invoice. Press Send again to finish it.' using errcode = 'P0001'; end if;
    if v_id is null then
      insert into app.invoice (to_name, to_company, to_email, to_address, lines, subtotal_cents, tax_bps, tax_cents, total_cents, due_on, note, deposit_request_id, deposit_cents, created_by)$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$v_due, v_note, app.me()) returning * into i;$o$, $n$v_due, v_note, v_rental, v_cents, app.me()) returning * into i;$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$due_on = v_due, note = v_note where id = v_id and status = 'draft' returning * into i;$o$, $n$due_on = v_due, note = v_note, deposit_request_id = v_rental, deposit_cents = v_cents, deposit_told_at = null, deposit_payment_id = null, deposit_asked_at = null where id = v_id and status = 'draft' returning * into i;
      if v_rental is null then update app.todo set done_at = now() where subject = 'invoice-deposit:' || v_id and done_at is null; end if;$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$  perform app.payreq_lock(coalesce((select x.number from app.invoice x where x.id = v_id), ''));$o$, $n$  perform 1 from app.rent_request where id = (select x.deposit_request_id from app.invoice x where x.id = v_id) for update;
  perform app.payreq_lock(coalesce((select x.number from app.invoice x where x.id = v_id), ''));$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$    update app.invoice set status = 'sent', sent_at = now(), sent_by = app.me() where id = i.id;$o$, $n$    if i.deposit_request_id is not null then return app.invoice_deposit_take(i); end if;
    update app.invoice set status = 'sent', sent_at = now(), sent_by = app.me() where id = i.id;$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$if i.status not in ('draft', 'sent') then$o$, $n$if i.status not in ('draft', 'sent') and not (i.status = 'paid' and i.payment_id is null and i.deposit_at is not null) then$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$set status = 'void', void_why = v_why where$o$, $n$set status = 'void', void_why = v_why, paid_at = null where$n$);
select pg_temp.patch_fn('app.d_invoice_do(jsonb)'::regprocedure, $o$jsonb_build_array(jsonb_build_object('code', 'invoice_sent', 'to', jsonb_build_array(i.to_email), 'data', jsonb_build_object(
    'first', app.first_name(i.to_name), 'number', i.number, 'total_cents', i.total_cents, 'currency', 'CAD', 'due_on', i.due_on, 'note', i.note, 'again', v_do = 'remind', 'overdue', i.due_on < app.toronto_today(), 'path', '/invoice/' || i.view_key)))$o$, $n$jsonb_build_array(app.invoice_notice(i, v_do = 'remind'))$n$);

-- what is open on an invoice is the total without the deposit. A draft is open nowhere, so the collected part and the kept part are one number
select pg_temp.patch_fn('app.invoice_json(app.invoice)'::regprocedure, $o$'total_cents', i.total_cents,$o$, $n$'total_cents', i.total_cents, 'deposit_cents', i.deposit_cents, 'left_cents', i.total_cents - i.deposit_cents, 'deposit_at', i.deposit_at, 'rental', (select q.number from app.rent_request q where q.id = i.deposit_request_id),$n$);
select pg_temp.patch_fn('app.d_invoices(jsonb)'::regprocedure, $o$'reported', app.transfer_reported(array[i.number]))$o$, $n$'reported', app.transfer_reported(array[i.number]), 'by_deposit', i.payment_id is null and i.deposit_at is not null,
        'deposit_back', (select a.status from app.refund_ask a where a.payment_id = i.deposit_payment_id and i.status = 'void' order by a.created_at desc limit 1), 'held_cents', (select (app.deposit_held(q)).amount_cents from app.rent_request q where q.id = i.deposit_request_id), 'rental_id', i.deposit_request_id)$n$);
select pg_temp.patch_fn('app.d_invoices(jsonb)'::regprocedure, $o$coalesce(sum(total_cents), 0)$o$, $n$coalesce(sum(total_cents - deposit_cents), 0)$n$);
select pg_temp.patch_fn('app.api_invoice_begin(jsonb)'::regprocedure, $o$i.total_cents$o$, $n$i.total_cents - i.deposit_cents$n$);
select pg_temp.patch_fn('app.invoice_paid()'::regprocedure, $o$'total_cents', i.total_cents,$o$, $n$'total_cents', i.total_cents - i.deposit_cents,$n$);
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, $o$select i.total_cents from app.invoice i$o$, $n$select i.total_cents - i.deposit_cents from app.invoice i$n$);
select pg_temp.patch_fn('app.back_left(text)'::regprocedure, $o$select i.total_cents from app.invoice i$o$, $n$select i.total_cents - i.deposit_cents from app.invoice i$n$);
select pg_temp.patch_fn('app.owed_open()'::regprocedure, $o$coalesce(i.to_company, i.to_name), i.total_cents, 'CAD'$o$, $n$coalesce(i.to_company, i.to_name), i.total_cents - i.deposit_cents, 'CAD'$n$);
select pg_temp.patch_fn('app.api_tick_books(jsonb)'::regprocedure, $o$app.dollars(r.total_cents) || ' to '$o$, $n$app.dollars(r.total_cents - r.deposit_cents) || ' to '$n$);

-- a draft that keeps a deposit is not forgotten, and a collection whose answer was lost is finished
select pg_temp.patch_fn('app.api_tick_books(jsonb)'::regprocedure, $o$v_back bigint; v_n integer;$o$, $n$v_back bigint; v_n integer; v_out jsonb := '[]';$n$);
select pg_temp.patch_fn('app.api_tick_books(jsonb)'::regprocedure, $o$  insert into app.books_month (month)$o$, $n$  for r in select i.id from app.invoice i join app.payment y on y.id = i.deposit_payment_id and y.status = 'succeeded' where i.status = 'draft' and i.deposit_asked_at < now() - interval '5 minutes' loop v_out := v_out || app.invoice_collected(r.id); end loop;
  for r in update app.invoice i set deposit_told_at = now() from app.rent_request q where q.id = i.deposit_request_id and i.status = 'draft' and i.deposit_told_at is null and q.status in ('closed', 'cancelled') and coalesce(q.closed_at, q.cancelled_at) < now() - interval '2 days' and i.created_at < now() - interval '2 days' returning i.id, i.number, q.number as rental loop
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Send or cancel invoice ' || r.number || ': it keeps the deposit of ' || r.rental, 1, 'payment', 'invoice_deposit', 'finance', '/staff/invoices/' || r.id, 'invoice-deposit:' || r.id) on conflict (subject) where done_at is null do nothing;
  end loop;
  insert into app.books_month (month)$n$);
select pg_temp.patch_fn('app.api_tick_books(jsonb)'::regprocedure, $o$'notices', app.etransfer_chase())$o$, $n$'notices', v_out || app.etransfer_chase())$n$);

-- kept for an invoice: it does not go back, a claim does not take it, and nobody releases it
select pg_temp.patch_fn('app.deposit_blockers(uuid)'::regprocedure, $o$    union all select 2, 'owed', case when count(*) = 1$o$, $n$    union all select 1, 'invoice', 'Invoice ' || i.number || ' uses this deposit', null, i.created_at, null from q join app.invoice i on i.deposit_request_id = q.id and i.status = 'draft'
    union all select 2, 'owed', case when count(*) = 1$n$);
select pg_temp.patch_fn('app.d_deposit_release(jsonb)'::regprocedure, $o$  b := app.deposit_blockers(v.id);$o$, $n$  if (app.deposit_invoice(v.id)).status = 'draft' then raise exception 'Invoice % uses this deposit. Send it, cancel it, or untick the deposit on it.', (app.deposit_invoice(v.id)).number using errcode = 'P0001'; end if;
  b := app.deposit_blockers(v.id);$n$);
select pg_temp.patch_fn('app.d_claim_capture(jsonb)'::regprocedure, $o$  if app.transfer_reported(array[c.number]) then$o$, $n$  if (app.deposit_invoice(c.request_id)).status = 'draft' then raise exception 'Invoice % uses this deposit. Cancel it, or untick the deposit on it, and collect the charge then.', (app.deposit_invoice(c.request_id)).number using errcode = 'P0001'; end if;
  if app.transfer_reported(array[c.number]) then$n$);
select pg_temp.patch_fn('app.d_claim_capture(jsonb)'::regprocedure, $o$where x.id = q.deposit_payment_id and x.kind = 'hold' and x.status = 'succeeded'$o$, $n$where x.id = q.deposit_payment_id and x.kind = 'hold' and x.status = 'succeeded' and not exists (select 1 from app.invoice i where i.deposit_payment_id = x.id)$n$);
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, $o$where y.id = q.deposit_payment_id and y.status in ('authorized', 'succeeded'))$o$, $n$where y.id = q.deposit_payment_id and y.status in ('authorized', 'succeeded') and not exists (select 1 from app.invoice i where i.deposit_payment_id = y.id))$n$);
select pg_temp.patch_fn('app.api_holds_renew(jsonb)'::regprocedure, $o$and c.method_id is not null
$o$, $n$and c.method_id is not null and not exists (select 1 from app.invoice i where i.deposit_request_id = q.id and i.status = 'draft' and i.deposit_asked_at > now() - interval '15 minutes')
$n$);

-- the books: a deposit used on an invoice is what we invoiced and its tax, not the lister's money. Given back: the same, turned round
select pg_temp.patch_fn('app.ledger_parts(text, text)'::regprocedure, $o$    if p_kind = 'hold' then return$o$, $n$    if p_kind = 'hold' and exists (select 1 from app.invoice i join app.payment y on y.id = i.deposit_payment_id and y.status = 'succeeded' where i.deposit_request_id = q.id) then
      return (select app.ledger_parts(i.number, 'charge') from app.invoice i join app.payment y on y.id = i.deposit_payment_id and y.status = 'succeeded' where i.deposit_request_id = q.id limit 1); end if;
    if p_kind = 'hold' then return$n$);
select pg_temp.patch_fn('app.ledger_refund(app.payment)'::regprocedure, $o$  if jsonb_array_length(v_parts) = 0 then return null; end if;  -- its payment is posted first$o$, $n$  if jsonb_array_length(v_parts) = 0 then return null; end if;  -- its payment is posted first
  if exists (select 1 from app.invoice i where i.deposit_payment_id = x.parent_id) then
    v_amt := app.ledger_base(x.amount_cents, x.currency, v_day);
    return app.ledger_post('refund:' || x.id, 'refund', v_day, x.reference, 'Deposit hold given back for ' || x.reference, app.ledger_alloc(v_amt, v_parts) || jsonb_build_array(jsonb_build_object('a', coalesce(v_cash, '1000'), 'cents', -v_amt)));
  end if;$n$);
select pg_temp.patch_fn('app.ledger_wallet(app.wallet_entry)'::regprocedure, $o$  if w.kind = 'spent' and v_parts is not null then$o$, $n$  if w.kind = 'refund' then v_parts := coalesce((select app.ledger_parts(i.number, 'charge') from app.refund_ask a join app.invoice i on i.deposit_payment_id = a.payment_id where a.id = w.refund_ask_id limit 1), v_parts); end if;
  if w.kind = 'spent' and v_parts is not null then$n$);
select pg_temp.patch_fn('app.refund_to_wallet()'::regprocedure, $o$coalesce('Refund for rental '$o$, $n$coalesce('Refund of the deposit used on invoice ' || (select i.number from app.invoice i where i.deposit_payment_id = new.payment_id limit 1), 'Refund for rental '$n$);
select pg_temp.patch_fn('app.ledger_left(app.rent_request, bigint)'::regprocedure, $o$and j.memo !~ '^(Deposit hold|Wallet (gift|reimbursement|adjust))'$o$, $n$and j.memo !~ '^(Deposit hold|Wallet refund: Refund of the deposit|Wallet (gift|reimbursement|adjust))'$n$);

-- the rental says it, to the team and to the renter
select pg_temp.patch_fn('app.d_request_more(jsonb)'::regprocedure, $o$    'proposals', app.proposals_json(q.id, 'staff'),$o$, $n$    'deposit_invoice', (select jsonb_build_object('id', i.id, 'number', i.number, 'status', i.status, 'cents', i.deposit_cents, 'collected', i.deposit_at is not null) from app.deposit_invoice(q.id) i where i.id is not null),
    'proposals', app.proposals_json(q.id, 'staff'),$n$);
select pg_temp.patch_fn('app.api_rental_money(jsonb)'::regprocedure, $o$    'charges', case when q.renter_id$o$, $n$    'deposit_invoice', case when q.renter_id = app.uuid_of(p, 'account_id') then (select jsonb_build_object('number', i.number, 'cents', i.deposit_cents, 'void', i.status = 'void') from app.deposit_invoice(q.id) i where i.deposit_at is not null) end,
    'charges', case when q.renter_id$n$);

revoke all on function app.deposit_held(app.rent_request), app.deposit_invoice(uuid), app.invoice_deposit(text, text, bigint, uuid), app.invoice_deposit_take(app.invoice), app.invoice_collected(uuid, boolean), app.invoice_notice(app.invoice, boolean), app.api_invoice_collected(jsonb), app.invoice_deposit_back() from public, anon, authenticated, service_role;
insert into app.api_allow (name) values ('sign_docs_chase'), ('invoice_collected');
update app.schema_marker set version = 299, applied_at = now();
