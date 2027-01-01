-- 0273 An e-Transfer finds what it pays (REQ-150): the bank's email is paired with the rental, order or invoice it is for. It is recorded
-- by itself only when an owner switched that on and nothing is in doubt; everything else waits for Finance. Finance can say that one did
-- not work, take a recorded payment back or move it: what it was for owes again everywhere, and the lister's payout waits until the money
-- is recorded again. The first half is the shared template of the kit (sql/bank-receipts.sql.tmpl). Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzzzzz_etransfer_match.sql
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- Bank receipts (REQ-112, reference platform REQ-1354): every Interac e-Transfer notice the business receives, paired with what a
-- customer owes. AJ[A-Z]?[ -]?[0-9]+ is the business's own order or booking number, as a regular expression in capitals with an
-- optional space or dash, for instance AB[ -]?[0-9]+. Apply after alerts.sql.tmpl and payments.sql.tmpl, then write the hooks.
--
-- MONEY RULE. A payment is recorded by itself only when an owner switched it on AND the email carries Interac's own signature
-- AND the money is deposited AND it has a bank reference AND exactly one open amount fits: its number in the message and no more
-- than is owed, or (no number at all) the sender's full name and exactly the amount owed or one of its parts. A number we do not
-- know never falls back to a name. A payment a person recorded already is not recorded again. Up to $1 above what is owed counts as
-- what is owed, with the number or the full name, when no amount fits exactly: what is owed is recorded, the rest is kept in extra_cents.
-- WHO DECIDES (REQ-136, reference platform REQ-1468): the code first. After 4 minutes the site's AI may NAME an order (src/payments/
-- etransfer-judge.ts); app._bank_pick checks it and records or refuses. Then a To do for Finance: the finance agent takes it like any
-- other, reads the orders it names and leaves a note. An agent never records money. A person decides last.
create table app.bank_receipt (
  id             uuid primary key default gen_random_uuid(),
  ref            text not null unique check (length(ref) between 3 and 300),
  amount_cents   bigint not null check (amount_cents between 1 and 10000000),
  sender_name    text check (length(sender_name) <= 120),
  memo           text check (length(memo) <= 400),
  bank_reference text unique check (bank_reference ~ '^[A-Z0-9]{6,40}$'),
  sent_at        timestamptz not null,
  verified       boolean not null default false,
  sender_check   text check (length(sender_check) <= 200),
  deposited      boolean not null default false,
  received_at    timestamptz not null default now(),
  status         text not null default 'new' check (status in ('new', 'recorded', 'ignored')),
  item           text,
  payment_ref    text unique,
  how            text check (how in ('by itself', 'by the site''s AI', 'by a person', 'recorded before')),
  note           text check (length(note) <= 500),
  asked_at       timestamptz,
  extra_cents    bigint not null default 0 check (extra_cents between 0 and 100),
  payer_of       text, -- the customer it was for, as app._bank_name writes it: who paid for one customer before is known
  ai_at          timestamptz, -- when the site's AI was done with it: it named one, none, or did not answer
  ai_said        text check (length(ai_said) <= 500),
  settled_by     uuid,
  settled_at     timestamptz,
  check ((status = 'recorded') = (payment_ref is not null)),
  check ((status = 'new') = (settled_at is null))
);
create index bank_receipt_new on app.bank_receipt (received_at) where status = 'new';
create index bank_receipt_sender on app.bank_receipt (lower(sender_name)) where status = 'recorded';
create table app.bank_receipt_setting (
  only_one   boolean primary key default true check (only_one),
  by_itself  boolean not null default false,
  changed_by uuid,
  changed_at timestamptz
);
insert into app.bank_receipt_setting default values;
alter table app.bank_receipt enable row level security;
alter table app.bank_receipt_setting enable row level security;
revoke all on app.bank_receipt, app.bank_receipt_setting from public, anon, authenticated;

-- ---- the business writes these again with its own tables (same signatures)
-- what can be paid now: one row for each open amount. parts: the amounts it may be paid in, when it has parts.
create function app._bank_owed() returns table (item text, number text, names text[], owed_cents bigint, parts bigint[], url text)
language sql stable set search_path = app, pg_temp as $$ select null::text, null::text, null::text[], null::bigint, null::bigint[], null::text where false $$;
-- e-Transfers and bank payments people recorded by hand since that day
create function app._bank_paid(p_since date) returns table (item text, number text, names text[], amount_cents bigint, paid_on date, bank_ref text, payment_ref text)
language sql stable set search_path = app, pg_temp as $$ select null::text, null::text, null::text[], null::bigint, null::date, null::text, null::text where false $$;
-- Record it the way a person would and answer the payment's own id. It locks the item, checks again what is owed, and raises when
-- it does not fit. The payment keeps the bank reference, and _bank_paid gives it back. p_staff is null when it is recorded by itself.
create function app._bank_record(p_item text, p_amount_cents bigint, p_day date, p_bank_reference text, p_staff uuid) returns text
language plpgsql set search_path = app, pg_temp as $$ begin raise exception 'This business does not record bank payments here yet.' using errcode = 'P0001'; end $$;
-- What was written with the customer of one item between two moments: mine is true when WE wrote it. Facts to weigh, never proof by itself.
create function app._bank_words(p_item text, p_from timestamptz, p_to timestamptz) returns table (at timestamptz, mine boolean, body text)
language sql stable set search_path = app, pg_temp as $$ select null::timestamptz, null::boolean, null::text where false $$;
create function app._bank_todo(p_ref text, p_title text, p_detail text) returns void
language sql set search_path = app, pg_temp as $$
  insert into app.todo (title, priority, source) select p_title || ' ' || p_detail, 1, 'bank_receipt:' || p_ref
   where not exists (select 1 from app.todo where source = 'bank_receipt:' || p_ref and done_at is null) $$;
create function app._bank_todo_close(p_ref text) returns void
language sql set search_path = app, pg_temp as $$ update app.todo set done_at = now() where source = 'bank_receipt:' || p_ref and done_at is null $$;

-- ---- reading a message and a name
create or replace function app._mail_numbers(p_text text) returns text[]
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce(array_agg(distinct regexp_replace(m[1], '[^A-Z0-9]', '', 'g')), '{}')
    from regexp_matches(upper(left(coalesce(p_text, ''), 4000)), '(?:^|[^A-Z0-9])(AJ[A-Z]?[ -]?[0-9]+)(?![A-Z0-9])', 'g') m $$;
-- the words of a name in one order, without accents or marks; null when it is not a full name
create function app._bank_name(p_name text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select case when count(*) >= 2 then string_agg(w, ' ' order by w) end
    from regexp_split_to_table(regexp_replace(translate(lower(coalesce(p_name, '')), 'àâäáãéèêëíîïóôöõúùûüçñ''.', 'aaaaaeeeeiiioooouuuucn'), '[^a-z]+', ' ', 'g'), ' ') w where w <> '' $$;

-- payments a person recorded by hand that may be this one: the same amount for the same number or person, not tied to an email
create function app._bank_hand(r app.bank_receipt) returns table (item text, number text, bank_ref text, paid_on date, payment_ref text)
language sql stable set search_path = app, pg_temp as $$
  select p.item, p.number, p.bank_ref, p.paid_on, p.payment_ref from app._bank_paid((r.sent_at at time zone 'America/Toronto')::date - 3) p
   where p.amount_cents = r.amount_cents
     and upper(regexp_replace(coalesce(p.bank_ref, ''), '[^A-Za-z0-9]', '', 'g')) is distinct from r.bank_reference
     and not exists (select 1 from app.bank_receipt b where b.payment_ref = p.payment_ref)
     and (regexp_replace(upper(p.number), '[^A-Z0-9]', '', 'g') = any (app._mail_numbers(r.memo)) or exists (select 1 from unnest(p.names) n where app._bank_name(n) = app._bank_name(r.sender_name))) $$;
create function app._bank_by_hand(r app.bank_receipt) returns int
language sql stable set search_path = app, pg_temp as $$ select count(*)::int from app._bank_hand(r) $$;

-- Written down by hand around that day or later for this customer, with no bank email of its own: it may be this money with another amount, day or
-- order. Then nothing is recorded without a person. Null when there is none.
create function app._bank_typed(r app.bank_receipt, p_number text, p_names text[]) returns text
language sql stable set search_path = app, pg_temp as $$
  select '$' || to_char(p.amount_cents / 100.0, 'FM999999990.00') || coalesce(' on ' || p.number, '') from app._bank_paid((r.sent_at at time zone 'America/Toronto')::date - 5) p
   where (p.number = p_number or exists (select 1 from unnest(p.names) a join unnest(p_names) b on app._bank_name(a) = app._bank_name(b)))
     and not exists (select 1 from app.bank_receipt x where x.payment_ref = p.payment_ref or x.bank_reference = nullif(upper(regexp_replace(coalesce(p.bank_ref, ''), '[^A-Za-z0-9]', '', 'g')), ''))
   order by abs(p.amount_cents - r.amount_cents) limit 1 $$;
-- one of these customers, when the sender's earlier e-Transfers were for that one customer and nobody else
create function app._bank_payer(r app.bank_receipt, p_names text[]) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select coalesce(count(distinct x.payer_of) = 1 and bool_and(x.payer_of = any (select app._bank_name(n) from unnest(p_names) n)), false)
    from app.bank_receipt x where x.status = 'recorded' and x.verified and x.payer_of is not null and x.id <> r.id
     and app._bank_name(r.sender_name) is not null and lower(x.sender_name) = lower(r.sender_name) $$;

-- Every open amount this receipt may be for, with the signs that tie it. over: what was sent above what is owed (0: exact, or a part).
-- quoted, said and timing come from the customer's OWN words (quoted: names the amount as money within three days; said: within a day;
-- timing: they wrote at all around then, which proves nothing and is only shown).
create function app._bank_candidates(r app.bank_receipt) returns table (item text, number text, url text, names text[], owed_cents bigint, by_number boolean, name_full boolean, name_part boolean, quoted boolean, said boolean, timing boolean, fits boolean, over bigint, signs int, why text)
language sql stable set search_path = app, pg_temp as $$
  with o as (
    select x.*, coalesce(regexp_replace(upper(x.number), '[^A-Z0-9]', '', 'g') = any (app._mail_numbers(r.memo)), false) as num, exists (select 1 from unnest(x.names) n where app._bank_name(n) = app._bank_name(r.sender_name)) or r.amount_cents = x.owed_cents and app._bank_payer(r, x.names) as nf,
      exists (select 1 from unnest(x.names) n, regexp_split_to_table(regexp_replace(lower(n), '[^a-z]+', ' ', 'g'), ' ') w where length(w) >= 3 and w not in ('inc', 'ltd', 'corp', 'limited', 'company', 'group', 'services', 'the', 'and') and w = any (regexp_split_to_array(regexp_replace(lower(coalesce(r.sender_name, '')), '[^a-z]+', ' ', 'g'), ' '))) as np,
      r.amount_cents = x.owed_cents or coalesce(r.amount_cents = any (x.parts) and r.amount_cents <= x.owed_cents, false) as ex
      from app._bank_owed() x where x.owed_cents > 0),
  k as (
    select o.*, (r.amount_cents - o.owed_cents) as ov, w.quoted as q, w.said as sd, w.timing as t from o
      cross join lateral (select coalesce(bool_or(hit), false) as quoted, coalesce(bool_or(hit and z.at between r.sent_at - interval '24 hours' and r.sent_at + interval '2 hours'), false) as said, coalesce(bool_or(z.at between r.sent_at - interval '24 hours' and r.sent_at + interval '2 hours'), false) as timing
        from (select a.at, a.body ~* replace('(\$ ?AMT|(sent|send|sending|pay|paid|payment|transfer|transferred|transfered) [^0-9.]{0,30}AMT|(^|[^0-9.,])AMT ?(\$|dollars|bucks|cad))($|[^0-9.,]|[.,]($|[^0-9]))', 'AMT', regexp_replace((r.amount_cents / 100)::text, '(\d)(\d{3})$', '\1,?\2') || case when r.amount_cents % 100 = 0 then '(\.00)?' else '\.' || lpad((r.amount_cents % 100)::text, 2, '0') end) as hit
                from app._bank_words(o.item, r.sent_at - interval '72 hours', r.sent_at + interval '2 hours') a where not a.mine) z) w
     where o.num or o.nf or o.np or o.ex or w.quoted)
  select k.item, k.number, k.url, k.names, k.owed_cents, k.num, k.nf, k.np, k.q, k.sd, k.t, k.ex or k.ov between 1 and 100, greatest(k.ov, 0), k.np::int + k.q::int + k.ex::int,
    concat_ws(', ', case when k.num then 'its number is in the message' end, case when k.nf then 'the sender is known as this customer' when k.np then 'the sender shares a name with this customer' end,
      case when k.ex then 'the amount is what is owed' when k.ov between 1 and 100 then 'the amount is $' || to_char(k.ov / 100.0, 'FM0.00') || ' over what is owed' when k.ov > 0 then 'the amount is more than is owed' else 'the amount is less than is owed' end,
      case when k.q then 'the customer wrote this amount to us' when k.t then 'the customer wrote to us around that time' end) from k $$;

-- the sender is somebody else we know: the customer of another open amount that this fits
create function app._bank_someone_else(r app.bank_receipt, p_item text, p_names text[]) returns text
language sql stable set search_path = app, pg_temp as $$
  select coalesce(k.number, 'another order') from app._bank_candidates(r) k where k.item <> p_item and k.name_full and k.fits and not coalesce(k.names && p_names, false) order by k.over limit 1 $$;

-- What fits this receipt: {do: record | already | ask, item, number, url, payment_ref, why}. Changes nothing.
create function app._bank_judge(r app.bank_receipt) returns jsonb
language plpgsql stable set search_path = app, pg_temp as $$
declare v_nums text[] := app._mail_numbers(r.memo); v_day date := (r.sent_at at time zone 'America/Toronto')::date; v_n int; v record; o record; v_fit jsonb; v_who text;
begin
  -- a person recorded it before the email was read
  if r.bank_reference is not null then
    select p.* into v from app._bank_paid(v_day - 60) p where upper(regexp_replace(p.bank_ref, '[^A-Za-z0-9]', '', 'g')) = r.bank_reference limit 1;
    if found then
      if v.amount_cents = r.amount_cents and not exists (select 1 from app.bank_receipt b where b.payment_ref = v.payment_ref) then
        return jsonb_build_object('do', 'already', 'item', v.item, 'number', v.number, 'payment_ref', v.payment_ref);
      end if;
      return jsonb_build_object('do', 'ask', 'why', 'A payment with this bank reference is recorded already, and it does not match this one.');
    end if;
  end if;
  if cardinality(v_nums) > 1 then return jsonb_build_object('do', 'ask', 'why', 'The message names more than one number.'); end if;
  if cardinality(v_nums) = 1 then
    select count(*) over () as n, x.* into o from app._bank_owed() x where regexp_replace(upper(x.number), '[^A-Z0-9]', '', 'g') = v_nums[1] and x.owed_cents > 0 limit 1;
  else
    -- an exact amount wins over one that is up to $1 below what was sent
    select count(*) over () as n, k.* into o from app._bank_candidates(r) k where k.name_full and k.fits
       and (k.over = 0 or not exists (select 1 from app._bank_candidates(r) e where e.name_full and e.fits and e.over = 0)) limit 1;
  end if;
  if o.item is not null and o.n = 1 then v_fit := jsonb_build_object('item', o.item, 'number', o.number, 'url', o.url); end if;
  -- Recorded by hand, not tied to an email yet. It is this payment for certain only when it has no reference of its own, was
  -- recorded on the day it arrived or later, and nothing else is owed there. Every other likeness is a question for a person.
  v_n := app._bank_by_hand(r);
  if v_n = 1 and o.item is null then
    select p.* into v from app._bank_hand(r) p where nullif(btrim(p.bank_ref), '') is null and p.paid_on >= v_day;
    if v.payment_ref is not null then return jsonb_build_object('do', 'already', 'item', v.item, 'number', v.number, 'payment_ref', v.payment_ref); end if;
  end if;
  if v_n > 0 then
    return jsonb_build_object('do', 'ask', 'why', 'A person recorded the same amount by hand. It may be this payment.') || coalesce(v_fit, '{}');
  end if;
  if o.item is null then
    return jsonb_build_object('do', 'ask', 'why', case when cardinality(v_nums) = 1 then 'The number in the message is not waiting for a payment.' else 'No open amount fits the sender and the amount.' end);
  elsif o.n > 1 then
    return jsonb_build_object('do', 'ask', 'why', 'It fits more than one open amount.');
  elsif cardinality(v_nums) = 1 and r.amount_cents > o.owed_cents + 100 then
    return v_fit || jsonb_build_object('do', 'ask', 'why', 'It is more than what is owed.');
  elsif cardinality(v_nums) = 0 and r.memo ~ '[0-9]{3,}' then
    return v_fit || jsonb_build_object('do', 'ask', 'why', 'The message has a number we do not know.');
  end if;
  v_who := app._bank_typed(r, o.number, o.names);
  if v_who is not null then return v_fit || jsonb_build_object('do', 'ask', 'why', v_who || ' was written down by hand around that day, with no bank email of its own. It may be this payment.'); end if;
  if cardinality(v_nums) = 1 and not coalesce((select k.name_full from app._bank_candidates(r) k where k.item = o.item), false) then
    v_who := app._bank_someone_else(r, o.item, o.names);
    if v_who is not null then return v_fit || jsonb_build_object('do', 'ask', 'why', 'The sender is the customer of ' || v_who || ', which this amount fits too.'); end if;
  end if;
  return v_fit || jsonb_build_object('do', 'record');
end $$;

-- What stops it from being recorded without a person: null when nothing does. Once a person was asked, or five days after it was sent, only
-- a person records it: by then they may have written it down elsewhere, and a new order may fit old money.
create function app._bank_missing(r app.bank_receipt) returns text
language sql stable set search_path = app, pg_temp as $$
  select case when not r.verified then case when r.sender_check like 'The email is more than%' then r.sender_check else 'It is not proven that this email is from Interac.' end
    when not r.deposited then 'The e-Transfer still has to be accepted.'
    when r.bank_reference is null then case when r.sender_check like 'Its bank reference%' then r.sender_check || ' Look there first.' else 'The email has no bank reference.' end
    when not (select by_itself from app.bank_receipt_setting) then 'Recording by itself is off.'
    when r.asked_at is not null or r.sent_at < now() - interval '5 days' then 'A person decides this one.' end $$;

create function app._bank_unproven_close() returns void
language plpgsql set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.bank_receipt where status = 'new' and not verified) then perform app._bank_todo_close('unproven'); end if;
end $$;

-- Records one receipt on one item: never more than is owed, up to $1 above it is kept beside the payment.
create function app._bank_write(r app.bank_receipt, p_item text, p_how text, p_note text, p_staff uuid) returns text
language plpgsql set search_path = app, pg_temp as $$
declare o record; v_pay text; v_extra bigint;
begin
  select x.* into o from app._bank_owed() x where x.item = p_item limit 1;
  if o.item is null then raise exception 'It is not owed any more.' using errcode = 'P0001'; end if;
  v_extra := greatest(r.amount_cents - o.owed_cents, 0);
  if v_extra > 100 then raise exception 'It is more than what is owed.' using errcode = 'P0001'; end if;
  v_pay := app._bank_record(p_item, r.amount_cents - v_extra, (r.sent_at at time zone 'America/Toronto')::date, r.bank_reference, p_staff);
  if v_pay is null then raise exception 'The payment was not recorded.' using errcode = 'P0001'; end if;
  update app.bank_receipt set status = 'recorded', item = p_item, payment_ref = v_pay, how = p_how, note = left(p_note, 500), extra_cents = v_extra, payer_of = app._bank_name(o.names[1]), settled_by = p_staff, settled_at = now() where id = r.id;
  return v_pay;
end $$;

-- Pair one receipt. One at a time in the whole business, so two emails can never both pay the same amount.
create function app._bank_pair(p_id uuid) returns text
language plpgsql set search_path = app, pg_temp as $$
declare r app.bank_receipt; j jsonb; v_pay text;
begin
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  select * into r from app.bank_receipt where id = p_id for update;
  if r.id is null or r.status <> 'new' then return r.status; end if;
  j := app._bank_judge(r);
  if j ->> 'do' = 'already' and r.verified then
    update app.bank_receipt set status = 'recorded', item = j ->> 'item', payment_ref = j ->> 'payment_ref', how = 'recorded before', note = null, settled_at = now() where id = r.id;
  elsif j ->> 'do' = 'record' and app._bank_missing(r) is null then
    begin
      v_pay := app._bank_write(r, j ->> 'item', 'by itself', null, null);
      -- a person may have recorded it between the look and the lock on the order
      if app._bank_by_hand(r) > 0 then raise exception 'A person recorded the same amount just now.' using errcode = 'P0001'; end if;
    exception when others then
      update app.bank_receipt set note = left('It could not be recorded: ' || sqlerrm, 500) where id = r.id;
      return 'new';
    end;
    insert into app.audit_log (actor, action, subject, detail) values ('system', 'bank_receipt.by_itself', r.id::text, jsonb_build_object('item', j ->> 'item', 'payment', v_pay, 'amount_cents', r.amount_cents));
  else
    update app.bank_receipt set note = concat_ws(' ', j ->> 'why', app._bank_missing(r)) where id = r.id;
    return 'new';
  end if;
  perform app._bank_todo_close(r.id::text);
  perform app._bank_unproven_close();
  return 'recorded';
end $$;

-- The site's AI named an order. It decides nothing: recorded with these checks, or refused with the reason. A shared first name, an amount
-- alone, or words WE wrote are no proof.
create function app._bank_pick(p_id uuid, p_item text, p_why text) returns text
language plpgsql set search_path = app, pg_temp as $$
declare r app.bank_receipt; k record; v text; v_pay text; v_why text := left(btrim(regexp_replace(coalesce(p_why, ''), '\s+', ' ', 'g')), 160);
begin
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  select * into r from app.bank_receipt where id = p_id for update;
  if r.id is null or r.status <> 'new' then raise exception 'It is settled already.' using errcode = 'P0001'; end if;
  v := app._bank_missing(r);
  if v is not null then raise exception '%', v using errcode = 'P0001'; end if;
  if length(v_why) < 10 then raise exception 'It gave no reason.' using errcode = 'P0001'; end if;
  select x.* into k from app._bank_candidates(r) x where x.item = p_item;
  if k.item is null then raise exception 'Nothing ties it to that order.' using errcode = 'P0001'; end if;
  if cardinality(app._mail_numbers(r.memo)) > 1 or not k.by_number and (cardinality(app._mail_numbers(r.memo)) = 1 or r.memo ~ '[0-9]{3,}') then raise exception 'The message names another number.' using errcode = 'P0001'; end if;
  if r.bank_reference is not null and exists (select 1 from app._bank_paid((r.sent_at at time zone 'America/Toronto')::date - 60) p where upper(regexp_replace(p.bank_ref, '[^A-Za-z0-9]', '', 'g')) = r.bank_reference) then raise exception 'Its bank reference is on a payment already.' using errcode = 'P0001'; end if;
  if app._bank_by_hand(r) > 0 then raise exception 'A person recorded the same amount by hand.' using errcode = 'P0001'; end if;
  v := app._bank_typed(r, k.number, k.names);
  if v is not null then raise exception '% was written down by hand around that day, with no bank email of its own.', v using errcode = 'P0001'; end if;
  if k.over > 100 then raise exception 'It is more than what is owed.' using errcode = 'P0001'; end if;
  if not (k.by_number or k.name_full) then
    if k.over > 0 or not k.fits then raise exception 'Without the name or the number the amount must be exact.' using errcode = 'P0001'; end if;
    if not (k.name_part and k.quoted) then raise exception 'It needs a shared name and the customer''s own words about this amount (found: %).', k.why using errcode = 'P0001'; end if;
    select coalesce(x.number, 'Another order') into v from app._bank_candidates(r) x where x.item <> k.item and x.fits and x.over = 0 and not k.said limit 1;
    if v is not null then raise exception '% fits as well.', v using errcode = 'P0001'; end if;
  elsif not k.fits and not k.by_number and not k.said then raise exception 'It is not the amount owed, and the customer did not write that they send this much.' using errcode = 'P0001';
  end if;
  if not k.name_full then
    v := app._bank_someone_else(r, k.item, k.names);
    if v is not null then raise exception 'The sender is the customer of %.', v using errcode = 'P0001'; end if;
  end if;
  select coalesce(x.number, 'Another order') into v from app._bank_candidates(r) x where x.item <> k.item and x.over <= 100 and (x.by_number, x.name_full, x.signs) >= (k.by_number, k.name_full, k.signs) limit 1;
  if v is not null then raise exception '% fits as well.', v using errcode = 'P0001'; end if;
  v_pay := app._bank_write(r, k.item, 'by the site''s AI', v_why || ' (' || k.why || ')', null);
  if app._bank_by_hand(r) > 0 then raise exception 'A person recorded the same amount just now.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values ('system', 'bank_receipt.by_ai', r.id::text, jsonb_build_object('item', k.item, 'payment', v_pay, 'amount_cents', r.amount_cents, 'why', v_why));
  perform app._bank_todo_close(r.id::text);
  perform app._bank_unproven_close();
  return v_pay;
end $$;

-- What waits for the site's AI, with everything it may choose from. Proven ones only, between minute 4 and 20.
create function app.bank_receipt_ai_due() returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'sender', r.sender_name, 'amount_cents', r.amount_cents, 'message', r.memo, 'sent', to_char(r.sent_at at time zone 'America/Toronto', 'Mon FMDD HH24:MI'), 'code', r.note, 'orders', c.list)), '[]')
    from (select * from app.bank_receipt b where b.status = 'new' and b.ai_at is null and b.asked_at is null and app._bank_missing(b) is null and b.received_at between now() - interval '20 minutes' and now() - interval '4 minutes' order by b.received_at limit 5) r
    cross join lateral (select jsonb_agg(jsonb_build_object('order', k.number, 'customer', k.names[1], 'owed_cents', k.owed_cents, 'found', k.why,
        'words', (select jsonb_agg(to_char(w.at at time zone 'America/Toronto', 'Mon FMDD HH24:MI') || case when w.mine then ' us: ' else ' customer: ' end || left(w.body, 240) order by w.at)
                    from (select * from app._bank_words(k.item, r.sent_at - interval '72 hours', r.sent_at + interval '2 hours') order by at desc limit 10) w)) order by k.by_number desc, k.name_full desc, k.signs desc) as list
      from (select * from app._bank_candidates(r::app.bank_receipt) x where x.over <= 100 order by x.by_number desc, x.name_full desc, x.signs desc limit 10) k) c
   where c.list is not null $$;
-- p: id, order (the number it named, or null), why.
create function app.bank_receipt_ai_said(p jsonb) returns boolean
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.bank_receipt; v_items text[]; v_said text; v_ok boolean := false;
begin
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  select * into r from app.bank_receipt where id = (p ->> 'id')::uuid for update;
  if r.id is null or r.status <> 'new' or r.ai_at is not null then return false; end if;
  select array_agg(x.item) into v_items from app._bank_owed() x where x.number = p ->> 'order';
  if cardinality(v_items) = 1 then
    begin perform app._bank_pick(r.id, v_items[1], p ->> 'why'); v_ok := true; v_said := p ->> 'order';
    exception when others then v_said := (p ->> 'order') || ' looked right to the site''s AI, and was not recorded: ' || sqlerrm; end;
  elsif v_items is not null then v_said := (p ->> 'order') || ' has more than one open amount.';
  else v_said := coalesce('The site''s AI: ' || nullif(btrim(p ->> 'why'), ''), 'The site''s AI found no clear order.');
  end if;
  update app.bank_receipt set ai_at = now(), ai_said = left(v_said, 500) where id = r.id;
  return v_ok;
end $$;

-- An email arrived. p: ref (its message id), amount_cents, sender_name, memo, bank_reference, sent_at, verified, sender_check, deposited.
create function app.bank_receipt_take(p jsonb) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.bank_receipt; v app.bank_receipt; v_sent timestamptz := least(coalesce((p ->> 'sent_at')::timestamptz, now()), now());
begin
  v.ref := left(p ->> 'ref', 300); v.amount_cents := (p ->> 'amount_cents')::bigint; v.sender_name := nullif(left(btrim(p ->> 'sender_name'), 120), ''); v.memo := nullif(left(btrim(p ->> 'memo'), 400), '');
  v.bank_reference := nullif(left(regexp_replace(upper(coalesce(p ->> 'bank_reference', '')), '[^A-Z0-9]', '', 'g'), 40), ''); v.verified := coalesce((p ->> 'verified')::boolean, false); v.deposited := coalesce((p ->> 'deposited')::boolean, false);
  if length(v.bank_reference) < 6 then v.bank_reference := null; end if;
  v.sender_check := left(p ->> 'sender_check', 200);
  -- never by itself: a person looks at the date first
  if v_sent < now() - interval '30 days' then v.verified := false; v.sender_check := 'The email is more than 30 days old.'; end if;
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  select * into r from app.bank_receipt where ref = v.ref;
  if r.id is not null then return 'repeat'; end if;
  -- Interac writes twice about one transfer (sent, then deposited). Only a proven email changes a receipt we have.
  select * into r from app.bank_receipt where bank_reference = v.bank_reference for update;
  if r.id is not null then
    -- closed by a person as not real: the real one opens it again
    if not v.verified or r.status = 'recorded' or (r.status = 'ignored' and r.verified and (r.deposited or not v.deposited)) then return 'repeat'; end if;
    if not r.verified then
      update app.bank_receipt set status = 'new', how = null, note = null, settled_by = null, settled_at = null, asked_at = null, received_at = now(), ref = v.ref, amount_cents = v.amount_cents, sender_name = v.sender_name, memo = v.memo, sent_at = v_sent, verified = true, sender_check = v.sender_check, deposited = v.deposited where id = r.id;
    elsif r.amount_cents = v.amount_cents then
      -- accepted now: looked at again from the start
      update app.bank_receipt set status = 'new', how = null, settled_by = null, settled_at = null, asked_at = case when v.deposited and not r.deposited then null else asked_at end, received_at = case when v.deposited and not r.deposited then now() else received_at end, deposited = r.deposited or v.deposited, memo = coalesce(r.memo, v.memo), sender_name = coalesce(r.sender_name, v.sender_name) where id = r.id;
    else -- the same reference with another amount: kept without it, for a person
      insert into app.bank_receipt (ref, amount_cents, sender_name, memo, sent_at, verified, sender_check, deposited) values (v.ref, v.amount_cents, v.sender_name, v.memo, v_sent, true, 'Its bank reference is on another receipt.', v.deposited) returning * into r;
    end if;
  else
    insert into app.bank_receipt (ref, amount_cents, sender_name, memo, bank_reference, sent_at, verified, sender_check, deposited)
    values (v.ref, v.amount_cents, v.sender_name, v.memo, v.bank_reference, v_sent, v.verified, v.sender_check, v.deposited) returning * into r;
  end if;
  return app._bank_pair(r.id);
end $$;

-- Every few minutes: pair again what waits, then ask a person about each one that waited ten minutes. Emails that are not proven
-- share one To do, so nobody can fill the list with false ones.
create function app.bank_receipt_tick() returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.bank_receipt; j jsonb; v_done int := 0; v_asked int := 0; v_new int;
begin
  for r in select * from app.bank_receipt where status = 'new' order by asked_at is null desc, verified desc, received_at limit 200 loop
    if app._bank_pair(r.id) = 'recorded' then v_done := v_done + 1; continue; end if;
    -- asked again once a day: a To do that somebody closed without settling it comes back (app._bank_todo does nothing while one is open)
    if r.asked_at > now() - interval '1 day' or r.received_at > now() - interval '10 minutes' then continue; end if;
    select * into r from app.bank_receipt where id = r.id;
    -- the site's AI looks first, when there is an order to choose from
    if r.ai_at is null and app._bank_missing(r) is null and r.received_at > now() - interval '20 minutes' and exists (select 1 from app._bank_candidates(r) k where k.over <= 100) then continue; end if;
    if r.verified then
      j := app._bank_judge(r);
      perform app._bank_todo(r.id::text, case when r.deposited then 'Record' else 'Accept' end || ' the e-Transfer of $' || to_char(r.amount_cents / 100.0, 'FM999999990.00') || coalesce(' for ' || (j ->> 'number'), '') || '.',
        concat_ws(' ', r.note, r.ai_said, 'It may be: ' || (select string_agg(k.number || ' (' || k.why || ')', '; ' order by k.by_number desc, k.name_full desc, k.signs desc) from (select * from app._bank_candidates(r) x order by x.by_number desc, x.name_full desc, x.signs desc limit 3) k) || '.'));
    else
      perform app._bank_todo('unproven', 'Look at the e-Transfer emails that are not proven to be from Interac.', 'Check the bank account first. Record only money that is there.');
    end if;
    update app.bank_receipt set asked_at = now() where id = r.id;
    v_asked := v_asked + 1;
  end loop;
  select count(*) into v_new from app.bank_receipt where status = 'new';
  return jsonb_build_object('recorded', v_done, 'asked', v_asked, 'waiting', v_new);
end $$;

-- An owner, or a role that may record payments by hand.
create function app._bank_may(p_staff uuid) returns boolean
language sql stable set search_path = app, pg_temp as $$
  select exists (select 1 from app.staff s where s.id = p_staff and s.active and (s.owner or s.role in ('admin', 'finance'))) $$;

-- A person settles one. p: id, do = record (item) or ignore (note).
create function app.bank_receipt_settle(p jsonb, p_staff uuid) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare r app.bank_receipt; o record; v_pay text; v_note text := nullif(left(btrim(p ->> 'note'), 500), '');
begin
  if not app._bank_may(p_staff) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  select * into r from app.bank_receipt where id = (p ->> 'id')::uuid for update;
  if r.id is null then raise exception 'There is no such e-Transfer.' using errcode = 'P0002'; end if;
  if r.status <> 'new' then raise exception 'This e-Transfer is settled already.' using errcode = '22023'; end if;
  if p ->> 'do' = 'record' then
    select x.* into o from app._bank_owed() x where x.item = p ->> 'item' limit 1;
    if o.item is null then raise exception 'Choose an amount that is still owed.' using errcode = '22023'; end if;
    if r.amount_cents > o.owed_cents + 100 then raise exception 'It is more than what is owed. Record it on its own page, then close this one with a note.' using errcode = '22023'; end if;
    v_pay := app._bank_write(r, o.item, 'by a person', v_note, p_staff);
  elsif p ->> 'do' = 'ignore' then
    if coalesce(length(v_note), 0) < 3 then raise exception 'Write why it is closed.' using errcode = '22023'; end if;
    update app.bank_receipt set status = 'ignored', how = 'by a person', note = v_note, settled_by = p_staff, settled_at = now() where id = r.id;
  else raise exception 'Choose what to do.' using errcode = '22023';
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'bank_receipt.' || (p ->> 'do'), r.id::text, jsonb_build_object('item', p ->> 'item', 'payment', v_pay, 'amount_cents', r.amount_cents));
  perform app._bank_todo_close(r.id::text);
  perform app._bank_unproven_close();
  return jsonb_build_object('ok', true);
end $$;

create function app.bank_receipt_switch(p_on boolean, p_staff uuid) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if not exists (select 1 from app.staff where id = p_staff and active and owner) then raise exception 'Only an owner changes this.' using errcode = '42501'; end if;
  update app.bank_receipt_setting set by_itself = coalesce(p_on, false), changed_by = p_staff, changed_at = now();
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'bank_receipt.switch', 'by_itself', jsonb_build_object('on', coalesce(p_on, false)));
end $$;

create function app.bank_receipt_list(p_staff uuid) returns jsonb
language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if not app._bank_may(p_staff) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  return jsonb_build_object('by_itself', (select by_itself from app.bank_receipt_setting), 'owner', (select owner from app.staff where id = p_staff),
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'amount_cents', r.amount_cents, 'sender', r.sender_name, 'memo', r.memo, 'bank_reference', r.bank_reference, 'at', r.sent_at,
        'verified', r.verified, 'deposited', r.deposited, 'why', coalesce(nullif(concat_ws(' ', j ->> 'why', app._bank_missing(r), r.ai_said), ''), r.note), 'item', j ->> 'item', 'number', j ->> 'number', 'url', j ->> 'url') order by r.verified desc, r.received_at desc), '[]')
      from (select * from app.bank_receipt where status = 'new' order by verified desc, received_at desc limit 100) r cross join lateral app._bank_judge(r::app.bank_receipt) j),
    'open', (select coalesce(jsonb_agg(jsonb_build_object('item', x.item, 'number', x.number, 'name', x.names[1], 'owed_cents', x.owed_cents) order by x.number), '[]') from (select * from app._bank_owed() limit 500) x),
    'settled', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'amount_cents', r.amount_cents, 'sender', r.sender_name, 'item', r.item, 'status', r.status, 'how', r.how, 'note', r.note, 'extra_cents', r.extra_cents, 'at', r.settled_at) order by r.settled_at desc), '[]')
      from (select * from app.bank_receipt where status <> 'new' order by settled_at desc limit 50) r));
end $$;

-- ---- this site's own tables
-- the receipt of a company invoice recorded from the bank's email, sent by the minute job once
alter table app.bank_receipt add column notices jsonb;
-- an e-Transfer recorded by itself has no person: then its bank reference says where it came from
-- locks-ok: the payment table is small, and the new rule only lets more in than the old one
alter table app.payment drop constraint payment_check3;
alter table app.payment add constraint payment_check3 check (kind <> 'manual' or (method <> 'card' and (recorded_by is not null or (method = 'etransfer' and (bank_ref is not null or status = 'canceled')))));
-- Finance told the payer that it did not work
alter table app.payment_request add column declined_at timestamptz, add column declined_why text check (length(declined_why) <= 300);

-- A payment that a person took back: what it was for owes again, and the lister is not paid out of it. Nothing is ever deleted here.
create table app.payment_back (
  id              uuid primary key default gen_random_uuid(),
  payment_id      uuid not null references app.payment (id),
  reference       text not null check (length(reference) between 3 and 40),
  party_id        uuid,                     -- who paid it
  request_id      uuid references app.rent_request (id), -- the rental it shows on (the first one of a cart)
  numbers         text[] not null default '{}', -- the rentals, the order or the tip whose payout stands on this money
  title           text not null,
  amount_cents    bigint not null check (amount_cents > 0),
  currency        text not null,
  again           boolean not null,         -- true: this row is what is owed. False: the record itself owes again (a monthly payment, a charge, a changed price, an invoice)
  in_payout       boolean not null default false, -- a charge that the lister has already, or that is part of a payout
  share           text check (share in ('ask', 'pay', 'keep')), -- let go, and the lister was to be paid out of it: a person decides, pays the lister anyway, or does not
  cut             jsonb not null default '{}', -- what was taken out of the lister's earnings for it, by rental: the next share is worked out of the earnings before any cut
  held            jsonb not null default '{}', -- the payouts on hold for it, each with the reason it was on hold for before
  method          text not null,
  bank_ref        text,
  reason          text not null check (length(reason) between 5 and 300),
  moved_to        text,
  staff_id        uuid,
  at              timestamptz not null default now(),
  settled_at      timestamptz,              -- paid again, or let go by a person
  settled_payment uuid,
  closed_why      text check (length(closed_why) <= 300),
  closed_by       uuid
);
create unique index payment_back_one on app.payment_back (reference) where settled_at is null;
create index payment_back_payment on app.payment_back (payment_id);
create index payment_back_settled on app.payment_back (settled_payment) where settled_payment is not null;
create index payment_back_request on app.payment_back (request_id);
create index payment_back_party on app.payment_back (party_id) where settled_at is null;
create index payment_back_numbers on app.payment_back using gin (numbers) where settled_at is null;
alter table app.payment_back enable row level security;
revoke all on app.payment_back from public, anon, authenticated, service_role;

-- what is owed again on a record whose payment was taken back: nothing once it was cancelled
create function app.back_owed(p_ref text) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select case split_part(b.reference, '-', 1)
      when 'AJS' then case when (select o.status in ('paid', 'handed_over', 'return_asked', 'closed') from app.sale_order o where o.number = b.reference) then b.amount_cents end
      when 'AJC' then greatest(b.amount_cents - coalesce((select sum(l.total_cents) from app.cart_checkout c join app.cart_line l on l.cart_id = c.id join app.rent_request q on q.id = l.request_id where c.number = b.reference and q.number <> all (b.numbers)), 0), 0)
      else case when (select q.status from app.rent_request q where q.id = b.request_id) <> 'cancelled' then b.amount_cents end end
    from app.payment_back b where b.reference = p_ref and b.again and b.settled_at is null), 0)::bigint $$;
-- money of this rental, order or tip was taken back and is still missing
create function app.back_due(p_number text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.payment_back b where b.settled_at is null and p_number = any (b.numbers)) $$;
-- its payout waits: for the money, or for a person who decides about the lister's share
create function app.back_open(p_number text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.payment_back b where (b.settled_at is null or b.share = 'ask') and p_number = any (b.numbers)) $$;
-- decided: what the lister still earns on it is paid out although the customer's payment is gone
create function app.back_decided(p_number text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select exists (select 1 from app.payment_back b where b.share in ('pay', 'keep') and p_number = any (b.numbers)) $$;
-- what is open on the record itself, whatever To do there is
create function app.back_left(p_ref text) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(case split_part(p_ref, '-', 1)
      when 'AJM' then (select i.amount_cents from app.instalment i where i.number = p_ref and i.status in ('due', 'failed'))
      when 'AJX' then (select greatest(c.approved_cents - c.collected_cents, 0) from app.claim c where c.number = p_ref and c.status in ('approved', 'charged'))
      when 'AJD' then (select greatest(app.change_due_cents(q), 0) from app.rental_change c join app.rent_request q on q.id = c.request_id where c.number = p_ref)
      when 'AJB' then (select i.total_cents from app.company_invoice i where i.number = p_ref and i.status = 'open')
      else app.back_owed(p_ref) end, 0)::bigint $$;
-- the lister's part of it: of what they earn on the rental, as much as this payment was of its price
create function app.back_share(b app.payment_back, p_number text) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select greatest(coalesce(case split_part(b.reference, '-', 1)
      when 'AJT' then (select t.cents from app.tip t where t.number = p_number)
      when 'AJS' then (select o.lister_earnings_cents from app.sale_order o where o.number = p_number)
      when 'AJX' then case when b.in_payout then b.amount_cents end
      else (select case when q.status = 'cancelled' then q.lister_earnings_cents
          else least(round((e.now + e.cut)::numeric
            * least(case split_part(b.reference, '-', 1) when 'AJC' then (select l.total_cents from app.cart_checkout k join app.cart_line l on l.cart_id = k.id where k.number = b.reference and l.request_id = q.id) when 'AJB' then app.invoice_cents(q) else b.amount_cents end, q.total_cents) / nullif(q.total_cents, 0)), e.now) end
        from app.rent_request q cross join lateral (select q.lister_earnings_cents - coalesce((select sum(c.collected_cents) from app.claim c where c.request_id = q.id), 0) as now,
            coalesce((select sum((k.cut ->> p_number)::bigint) from app.payment_back k where k.request_id = q.id or p_number = any (k.numbers)), 0) as cut) e where q.number = p_number) end, 0), 0)::bigint $$;
-- the numbers of this row whose share is not at the lister yet, and the payout it is in
create function app.back_waits(b app.payment_back) returns table (number text, cents bigint, payout uuid) language sql stable security definer set search_path = app, pg_temp as $$
  select n, app.back_share(b, n), z.id from unnest(b.numbers) n left join app.payout z on z.reference = n and z.status in ('pending', 'held', 'failed')
   where app.back_share(b, n) > 0 and (z.id is not null or exists (select 1 from app.rent_request q where q.number = n and q.payout_id is null) or exists (select 1 from app.sale_order o where o.number = n and o.payout_id is null and o.status in ('paid', 'handed_over', 'closed'))) $$;
create function app.paid_how(p_payment uuid) returns text language sql stable security definer set search_path = app, pg_temp as $$
  select case y.method when 'etransfer' then 'Interac e-Transfer' when 'card' then concat_ws(' ending ', coalesce(y.card_brand, 'Card'), y.card_last4) when 'bank' then 'Bank transfer' when 'cheque' then 'Cheque' when 'cash' then 'Cash' end
    from app.payment y where y.id = p_payment $$;
create function app.back_todo(p_subject text, p_title text, p_detail text) returns void language sql security definer set search_path = app, pg_temp as $$
  insert into app.todo (title, detail, priority, source, kind, role, url, subject) values (left(p_title, 300), p_detail, 1, 'payment', 'payment_back', 'finance', '/staff/money', p_subject)
    on conflict (subject) where done_at is null do update set title = excluded.title, detail = excluded.detail $$;

-- An open amount after a changed price that Finance let go. p_cents is the most that stays let go: a later lower price eats it first, so nobody gets money back that never came.
alter table app.rent_request add column change_let_go bigint not null default 0 check (change_let_go >= 0), add column change_let_go_parts jsonb;
alter function app.change_due_cents(app.rent_request) rename to change_gap_cents; -- what the changes add up to, before what was let go
create function app.change_due_cents(q app.rent_request) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select case when x.cents > 0 then greatest(x.cents - q.change_let_go, 0) else x.cents end from (select app.change_gap_cents(q) as cents) x $$;
revoke all on function app.change_due_cents(app.rent_request) from public, anon, authenticated;
grant execute on function app.change_due_cents(app.rent_request) to service_role;
create function app.change_let(p_request uuid, p_cents bigint) returns app.rent_request language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; v_cents bigint; v_parts jsonb;
begin
  select * into q from app.rent_request where id = p_request for update;
  perform app.change_put(q.id, q.change_let_go_parts);
  update app.rent_request set change_let_go = 0, change_let_go_parts = null where id = q.id returning * into q;
  v_cents := least(p_cents, greatest(app.change_due_cents(q), 0));
  v_parts := app.change_take(q.id, v_cents);
  update app.rent_request set change_let_go = v_cents, change_let_go_parts = v_parts where id = q.id returning * into q;
  return q;
end $$;
select pg_temp.patch_fn('app.change_credit_sync(uuid, uuid)'::regprocedure, $o$  v_due := app.change_due_cents(q);$o$, $n$  if q.change_let_go > 0 then q := app.change_let(q.id, q.change_let_go); end if;
  v_due := app.change_due_cents(q);$n$);

-- ---- the e-Transfer and what it pays
-- Everything an e-Transfer can pay now, the amount that Finance can record on it today, and where the payer pays it.
create function app.owed_open() returns table (ref text, party_id uuid, names text[], cents bigint, url text, path text, title text, email text)
language sql stable security definer set search_path = app, pg_temp as $$
  with r as materialized (
    select q.number as ref, q.renter_id as party, null::text as extra, (case when f.status in ('open', 'expired') and f.plan = 'full' and f.amount_cents + f.wallet_cents = q.total_cents then f.amount_cents else q.total_cents end)::bigint as cents, q.currency, q.id as request, '#pay' as at, null::text as title
      from app.rent_request q left join lateral (select x.* from app.payment_request x where x.reference = q.number and x.kind = 'charge' order by x.created_at desc limit 1) f on true
     where q.status = 'accepted' and q.end_date >= app.toronto_today() and f.plan is distinct from 'monthly'
    union all select b.reference, b.party_id, null, app.back_owed(b.reference), b.currency, b.request_id, '#owed', b.title from app.payment_back b where b.again and b.settled_at is null
    union all select i.number, q.renter_id, null, app.owed_cents(i.number), q.currency, q.id, '#owed', null from app.instalment i join app.rent_request q on q.id = i.rent_request_id where i.status in ('due', 'failed') and i.due_on <= app.toronto_today()
    union all select e.number, q.renter_id, null, app.owed_cents(e.number), q.currency, q.id, '#owed', null from app.rental_extension e join app.rent_request q on q.id = e.request_id where e.status in ('accepted', 'failed') and q.status in ('confirmed', 'active')
    union all select c.number, q.renter_id, null, app.owed_cents(c.number), q.currency, q.id, '#owed', null from app.claim c join app.rent_request q on q.id = c.request_id where (c.status = 'approved' or (c.status = 'charged' and c.approved_cents > c.collected_cents)) and (app.todo_open('claim-balance:' || c.id) or app.todo_open('claim-capture:' || c.id))
    union all select d.number, q.renter_id, null, app.owed_cents(d.number), q.currency, q.id, '#owed', null
      -- most changes of the past are settled: one pass over all of them finds the few that are not, and only those are worked out
      from (select x.request_id, (array_agg(x.number order by x.created_at desc) filter (where x.settles))[1] as number,
              coalesce(sum(x.delta_cents + x.plan_cents + x.hand_cents) filter (where x.settles), 0) - coalesce(sum(y.cents), 0) as gap
              from app.rental_change x left join (select z.reference, sum(z.captured_cents) as cents from app.payment z where z.reference like 'AJD-%' and z.kind in ('charge', 'manual') and z.status = 'succeeded' group by 1) y on y.reference = x.number group by 1) d
        left join (select a.request_id, sum(a.amount_cents) as cents from app.refund_ask a where a.change and a.status in ('approved', 'sending', 'done', 'failed') group by 1) a on a.request_id = d.request_id
        join app.rent_request q on q.id = d.request_id where d.gap + coalesce(a.cents, 0) > q.change_let_go and q.status in ('confirmed', 'active', 'returned', 'closed')
    -- a cart, an order, a tip or something bought from us: its own link, as the list Waiting for an e-Transfer shows it
    union all select f.reference, f.party_id, null, f.amount_cents, coalesce((select c.currency from app.cart_checkout c where c.number = f.reference), (select o.currency from app.sale_order o where o.number = f.reference), (select t.currency from app.tip t where t.number = f.reference), 'CAD'), null, null, coalesce(f.reason, f.reference)
      from (select distinct on (x.reference) x.* from app.payment_request x where x.created_at > now() - interval '14 days' and x.reference ~ '^AJ[CSTP]-' and x.kind = 'charge' order by x.reference, x.created_at desc) f
     where f.status in ('open', 'expired') and f.intent_id is null and f.plan is distinct from 'monthly' and app.back_owed(f.reference) = 0 and not exists (select 1 from app.payment y where y.reference = f.reference and y.kind in ('charge', 'manual') and y.status = 'succeeded')
    union all select i.number, (select m.account_id from app.company_member m where m.company_id = c.id and m.role = 'owner' order by m.created_at limit 1), c.name, i.total_cents, i.currency, null, null, 'Invoice ' || i.number
      from app.company_invoice i join app.company c on c.id = i.company_id where i.status = 'open')
  select r.ref, r.party, array_remove(array[r.extra, a.name, (select s.signer_name from app.sign_request s join app.rent_request q on q.sign_request_id = s.id where q.id = r.request)], null), r.cents,
      case when r.request is not null then '/staff/requests/' || r.request when r.ref like 'AJB-%' then '/staff/companies' when r.ref like 'AJS-%' then '/staff/sales' else '/staff/money' end,
      case when r.request is not null then '/account/requests/' || r.request || r.at when r.ref like 'AJB-%' then (select '/account/company/invoices/' || i.id from app.company_invoice i where i.number = r.ref) when r.ref like 'AJS-%' then '/account/orders'
        when r.ref like 'AJC-%' then '/account/cart' when r.ref like 'AJT-%' then (select '/account/requests/' || t.request_id from app.tip t where t.number = r.ref) else '/account' end,
      coalesce(r.title, (select l.title from app.rent_request q join app.listing l on l.id = q.listing_id where q.id = r.request)),
      case when r.ref like 'AJB-%' then (select c.billing_email from app.company_invoice i join app.company c on c.id = i.company_id where i.number = r.ref) else a.email end
    from r left join app.account a on a.id = r.party where r.cents > 0 and upper(r.currency) = 'CAD' $$;

create or replace function app._bank_owed() returns table (item text, number text, names text[], owed_cents bigint, parts bigint[], url text)
language sql stable set search_path = app, pg_temp as $$ select o.ref, o.ref, o.names, o.cents, null::bigint[], o.url from app.owed_open() o $$;
create or replace function app._bank_paid(p_since date) returns table (item text, number text, names text[], amount_cents bigint, paid_on date, bank_ref text, payment_ref text)
language sql stable set search_path = app, pg_temp as $$
  select y.reference, y.reference, array_remove(array[a.name, (select c.name from app.company_invoice i join app.company c on c.id = i.company_id where i.number = y.reference)], null), y.captured_cents::bigint, (y.created_at at time zone 'America/Toronto')::date, y.bank_ref, y.id::text
    from app.payment y left join app.account a on a.id = y.party_id where y.kind = 'manual' and y.status = 'succeeded' and y.method in ('etransfer', 'bank', 'other') and y.created_at >= p_since::timestamp at time zone 'America/Toronto' $$;
-- true only while app._bank_record works: the checks for a person who types a payment are not for it
create function app._bank_writing() returns boolean language sql stable set search_path = app, pg_temp as $$ select coalesce(current_setting('app.bank_writing', true), '') = 'on' $$;
-- the same two functions a person records with (app.d_etransfer_record, app.d_company_paid): the exact amount, once
create or replace function app._bank_record(p_item text, p_amount_cents bigint, p_day date, p_bank_reference text, p_staff uuid) returns text
language plpgsql set search_path = app, pg_temp as $$
declare i app.company_invoice; v jsonb; v_pay uuid;
begin
  if p_bank_reference is null then raise exception 'The email has no bank reference. Record it below with the reference from your bank, then close this one.' using errcode = 'P0001'; end if;
  perform set_config('app.bank_writing', 'on', true);
  if p_item like 'AJB-%' then
    select * into i from app.company_invoice where number = p_item for update;
    if i.total_cents is distinct from p_amount_cents then raise exception 'Invoice % is paid in one amount, $%.', p_item, app.dollars(i.total_cents) using errcode = 'P0001'; end if;
    v := app.d_company_paid(jsonb_build_object('id', i.id, 'method', 'etransfer', 'bank_ref', p_bank_reference, 'note', 'e-Transfer ' || p_bank_reference || ', sent ' || p_day));
    select payment_id into v_pay from app.company_invoice where id = i.id;
    update app.bank_receipt set notices = v -> 'notices' where bank_reference = p_bank_reference;
  else
    v := app.d_etransfer_record(jsonb_build_object('reference', p_item, 'amount', to_char(p_amount_cents / 100.0, 'FM999999990.00'), 'bank_ref', p_bank_reference));
    v_pay := (v ->> 'payment_id')::uuid;
  end if;
  perform set_config('app.bank_writing', '', true);
  return v_pay::text;
end $$;
-- who pays it: one look at its own record, since the bank match asks for every open amount
create function app.owed_party(p_ref text) returns uuid language sql stable security definer set search_path = app, pg_temp as $$
  select case split_part(p_ref, '-', 1)
      when 'AJ' then (select q.renter_id from app.rent_request q where q.number = p_ref)
      when 'AJC' then (select c.renter_id from app.cart_checkout c where c.number = p_ref)
      when 'AJS' then (select o.buyer_id from app.sale_order o where o.number = p_ref)
      when 'AJT' then (select t.renter_id from app.tip t where t.number = p_ref)
      when 'AJB' then (select m.account_id from app.company_invoice i join app.company_member m on m.company_id = i.company_id and m.role = 'owner' where i.number = p_ref order by m.created_at limit 1)
      when 'AJP' then (select f.party_id from app.payment_request f where f.reference = p_ref order by f.created_at desc limit 1)
      else (select q.renter_id from app.rent_request q where q.id = app.owed_request(p_ref)) end $$;
create index phone_thread_key on app.phone_thread (app.biz_phone_key(phone));
create index inbound_mail_sender on app.inbound_mail (lower(from_address), received_at);
create or replace function app._bank_words(p_item text, p_from timestamptz, p_to timestamptz) returns table (at timestamptz, mine boolean, body text)
language sql stable set search_path = app, pg_temp as $$
  with k as (select a.id, lower(a.email) as email, app.biz_phone_key(a.phone) as phone from app.account a where a.id = (select app.owed_party(p_item)))
  select m.at, m.from_role <> 'renter', m.body from k join app.rent_request q on q.renter_id = k.id join app.rent_request_message m on m.request_id = q.id where not m.staff_only and m.at between p_from and p_to
  union all select m.created_at, m.author_id <> k.id, m.body from k join app.sale_order o on o.buyer_id = k.id join app.sale_message m on m.order_id = o.id where m.created_at between p_from and p_to
  union all select m.at, m.sender <> 'visitor', m.body from k join app.chat_conversation c on lower(c.email) = k.email join app.chat_message m on m.conversation_id = c.id where m.at between p_from and p_to
  union all select m.at, m.direction = 'out', m.body from k join app.phone_thread t on app.biz_phone_key(t.phone) = k.phone join app.phone_message m on m.thread_id = t.id where k.phone is not null and m.at between p_from and p_to
  union all select i.received_at, false, concat_ws(': ', nullif(i.subject, ''), left(i.body, 1000)) from k join app.inbound_mail i on lower(i.from_address) = k.email and i.proven where i.received_at between p_from and p_to $$;
create or replace function app._bank_todo(p_ref text, p_title text, p_detail text) returns void language sql set search_path = app, pg_temp as $$
  insert into app.todo (title, detail, priority, source, kind, role, url, subject, due) values (p_title, p_detail, 1, 'payment', 'bank_receipt', 'finance', '/staff/money', 'bank_receipt:' || p_ref, app.toronto_today())
    on conflict (subject) where done_at is null do nothing $$;
create or replace function app._bank_todo_close(p_ref text) returns void language sql set search_path = app, pg_temp as $$ update app.todo set done_at = now() where subject = 'bank_receipt:' || p_ref and done_at is null $$;
-- the emails of company invoices recorded from the bank, once
create function app.bank_receipt_notices() returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v jsonb := '[]'; r record;
begin
  for r in select b.id, b.notices from app.bank_receipt b where b.notices is not null for update skip locked loop
    v := v || r.notices; update app.bank_receipt set notices = null where id = r.id;
  end loop;
  return v;
end $$;

-- the money that is typed may be in a bank email already
create function app._bank_twice(p_ref text, p_party uuid, p_cents bigint, p_bank text, p jsonb) returns void
language plpgsql stable set search_path = app, pg_temp as $$
begin
  if coalesce(p ->> 'anyway', '') in ('true', 'on') then return; end if;
  if exists (select 1 from app.bank_receipt b cross join lateral app._bank_candidates(b) k where b.status = 'new' and b.verified and b.amount_cents between p_cents and p_cents + 100 and b.bank_reference is distinct from p_bank
       and k.item = p_ref and (k.by_number or k.name_full or cardinality(app._mail_numbers(b.memo)) = 0)) then
    raise exception 'A bank email of $% that may be for % waits on Money, under e-Transfers from the bank. Settle that one there, or tick "Record it anyway".', app.dollars(p_cents), p_ref using errcode = 'P0001'; end if;
  if exists (select 1 from app.bank_receipt b join app.payment y on y.id::text = b.payment_ref where b.status = 'recorded' and y.status = 'succeeded' and y.party_id = p_party and p_cents in (b.amount_cents, y.amount_cents)
       and b.settled_at > now() - interval '5 days' and b.bank_reference is distinct from p_bank) then
    raise exception 'An e-Transfer of $% from this customer was recorded from its bank email in the last days. If this is another one, tick "Record it anyway".', app.dollars(p_cents) using errcode = 'P0001'; end if;
end $$;

select pg_temp.patch_fn('app.manual_payment_record(uuid, jsonb)'::regprocedure, $o$  if v_role is null then raise$o$, $n$  -- an e-Transfer recorded by itself: only from a proven bank email that waits, with its bank reference
  if p_staff is null and app._bank_writing() and p ->> 'method' = 'etransfer' and exists (select 1 from app.bank_receipt b where b.status = 'new' and b.verified and b.deposited and b.bank_reference = p ->> 'bank_ref') then v_owner := true;
  elsif v_role is null then raise$n$);
select pg_temp.patch_fn('app.manual_payment_record(uuid, jsonb)'::regprocedure, $o$captured_cents, note, recorded_by)
  values ($o$, $n$captured_cents, note, bank_ref, recorded_by)
  values ($n$);
select pg_temp.patch_fn('app.manual_payment_record(uuid, jsonb)'::regprocedure, $o$left(p ->> 'note', 500), p_staff)$o$, $n$left(p ->> 'note', 500), nullif(p ->> 'bank_ref', ''), p_staff)$n$);
select pg_temp.patch_fn('app.manual_payment_record(uuid, jsonb)'::regprocedure, $o$values (p_staff::text, 'payment.manual'$o$, $n$values (coalesce(p_staff::text, 'system'), 'payment.manual'$n$);

select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  perform app.need_role('admin', 'finance');$o$, $n$  if not app._bank_writing() then perform app.need_role('admin', 'finance'); end if;$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  if v_ref ~ '^AJ[MEXD]-' then$o$, $n$  if v_ref ~ '^AJ[MEXD]-' or app.back_owed(v_ref) > 0 then$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$'hex'), v_ref, q.renter_id, 'charge', v_owed,$o$, $n$'hex'), v_ref, coalesce(q.renter_id, (select b.party_id from app.payment_back b where b.reference = v_ref and b.settled_at is null)), 'charge', v_owed,$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$    v_cur := q.currency; q := null;$o$, $n$    v_cur := coalesce(q.currency, (select b.currency from app.payment_back b where b.reference = v_ref and b.settled_at is null)); q := null;$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$  if f.wallet_cents > 0 then$o$, $n$  if not app._bank_writing() then perform app._bank_twice(v_ref, f.party_id, v_amount, v_bank, p); end if;
  if f.wallet_cents > 0 then$n$);
select pg_temp.patch_fn('app.d_etransfer_record(jsonb)'::regprocedure, $o$'note', 'e-Transfer ' || v_bank));$o$, $n$'note', 'e-Transfer ' || v_bank, 'bank_ref', v_bank));$n$);

select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$  perform app.need_role('admin', 'finance');$o$, $n$  if not app._bank_writing() then perform app.need_role('admin', 'finance'); end if;$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$  if i.total_cents > 0 then
$o$, $n$  if i.total_cents > 0 and not app._bank_writing() and v_method in ('etransfer', 'bank', 'other') then
    perform app._bank_twice(i.number, (select account_id from app.company_member where company_id = c.id and role = 'owner' order by created_at limit 1), i.total_cents, null, p); end if;
  if i.total_cents > 0 then
$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$currency, note, recorded_by)$o$, $n$currency, note, bank_ref, recorded_by)$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$'Company invoice ' || i.number), 500), app.me())$o$, $n$'Company invoice ' || i.number), 500), case when app._bank_writing() then nullif(p ->> 'bank_ref', '') end, app.me())$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$values (app.me()::text, 'company.invoice_paid'$o$, $n$values (coalesce(app.me()::text, 'system'), 'company.invoice_paid'$n$);

-- ---- Finance says an e-Transfer did not work
create function app.d_etransfer_declined(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare o record; v_ref text := upper(btrim(coalesce(p ->> 'reference', ''))); v_why text := nullif(btrim(left(coalesce(p ->> 'reason', ''), 300)), '');
begin
  perform app.need_role('admin', 'finance');
  if v_ref !~ '^AJ[A-Z]?-[0-9]+$' then raise exception 'Type the reference, like AJ-1001.' using errcode = 'P0001'; end if;
  if length(coalesce(v_why, '')) < 5 then raise exception 'Say what went wrong. The customer reads it.' using errcode = 'P0001'; end if;
  perform app.staff_words_check(v_why);
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));
  perform app.payreq_lock(v_ref);
  select x.* into o from app.owed_open() x where x.ref = v_ref;
  if o.ref is null then raise exception 'Nothing is open on %, so there is no e-Transfer to send again.', v_ref using errcode = 'P0001'; end if;
  -- the money may be here: a customer who sends it again would pay twice
  if exists (select 1 from app.bank_receipt b cross join lateral app._bank_candidates(b) k where b.status = 'new' and k.item = v_ref and (k.by_number or k.name_full or k.fits and cardinality(app._mail_numbers(b.memo)) = 0)) then
    raise exception 'An e-Transfer that may be for % waits under e-Transfers from the bank. Settle that one first, so the customer does not pay twice.', v_ref using errcode = 'P0001'; end if;
  if not app.rate_check('etno:' || v_ref, 1, '10 minutes') then raise exception 'The customer was just told. Wait ten minutes before you tell them again.' using errcode = 'P0001'; end if;
  update app.payment_request set sent_at = null, declined_at = now(), declined_why = v_why, expires_at = case when status = 'open' then greatest(expires_at, now() + interval '3 days') else expires_at end
   where id = (select x.id from app.payment_request x where x.reference = v_ref and x.kind = 'charge' and x.status in ('open', 'expired') order by x.created_at desc limit 1);
  update app.todo set done_at = now() where subject = 'etransfer:' || v_ref and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'etransfer.declined', v_ref, jsonb_build_object('amount_cents', o.cents, 'reason', v_why));
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'notices', case when o.email is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'renter_etransfer_declined', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object(
    'first', case when v_ref like 'AJB-%' then null else app.first_name((select a.name from app.account a where a.id = o.party_id)) end, 'reference', v_ref, 'title', o.title, 'amount_cents', o.cents, 'currency', 'CAD', 'reason', v_why, 'path', o.path))) end);
end $$;

-- ---- a payment on the wrong record, or one that never came
create function app.payment_fix_who(p_ref text, p_party uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select case when p_ref like 'AJB-%' then (select jsonb_build_object('email', c.billing_email) from app.company_invoice i join app.company c on c.id = i.company_id where i.number = p_ref)
    else (select jsonb_build_object('email', a.email, 'first', app.first_name(a.name)) from app.account a where a.id = p_party) end $$;

-- every payout that stands on this row waits; what was sent already is for a person
create function app.back_hold(p_id uuid, p_why text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; x app.payout; v_held text[] := '{}'; v_sent text[] := '{}'; v_was jsonb; v_why text;
begin
  select * into b from app.payment_back where id = p_id for update;
  for x in select z.* from app.payout z where z.reference = any (b.numbers) and z.status in ('pending', 'failed', 'held', 'sent') order by z.id for update loop
    if x.status = 'sent' then v_sent := v_sent || x.reference; continue; end if;
    -- what it was on hold for before is kept, and given back when this is settled
    v_was := case when x.status <> 'held' then 'null'::jsonb else coalesce((select k.held -> x.id::text from app.payment_back k where k.held ? x.id::text order by k.at desc limit 1), to_jsonb(coalesce(x.hold_reason, 'On hold'))) end;
    v_why := 'The payment of ' || b.reference || ' was taken back: ' || p_why;
    update app.payout set status = 'held', held_by = case when x.status = 'held' then x.held_by else app.me() end, hold_reason = case when x.status = 'held' and x.hold_reason is not null then left(v_why, 180) || '. Also: ' || left(x.hold_reason, 110) else left(v_why, 300) end, updated_at = now() where id = x.id;
    update app.payment_back set held = held || jsonb_build_object(x.id, v_was) where id = b.id;
    v_held := v_held || x.reference;
  end loop;
  -- earnings that went into our fees have no payout of their own
  v_sent := v_sent || coalesce((select array_agg(r.number) from app.rent_request r where r.number = any (b.numbers) and r.payout_id is not null and not exists (select 1 from app.payout z where z.reference = r.number)), '{}');
  if cardinality(v_sent) > 0 then perform app.back_todo('payout-sent:' || b.id, 'The lister was already paid for ' || array_to_string(v_sent, ', ') || ', and the payment of ' || b.reference || ' was taken back', 'Get the $' || app.dollars(b.amount_cents) || ' from the customer first. If it never comes, agree with the lister what happens with the payout.'); end if;
  return jsonb_build_object('held', to_jsonb(v_held), 'sent', to_jsonb(v_sent));
end $$;
-- this row is settled: a payout that was on hold for something else too keeps that hold, with its own reason. p_go lifts the holds this row made. Returns what a person lifts.
create function app.back_release(p_id uuid, p_go boolean) returns text language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; x app.payout; v text[] := '{}';
begin
  select * into b from app.payment_back where id = p_id;
  for x in select z.* from app.payout z where b.held ? z.id::text and z.status = 'held' order by z.reference for update loop
    if app.back_open(x.reference) then continue;
    elsif b.held ->> x.id::text is not null then update app.payout set hold_reason = b.held ->> x.id::text, updated_at = now() where id = x.id;
    elsif p_go and x.request_id is null and app.payout_block_reason(x.party_id, true) is null then
      update app.payout set status = 'pending', attempts = 0, error = null, held_by = null, hold_reason = null, updated_at = now() where id = x.id;
    else v := v || x.reference; end if;
  end loop;
  return nullif(array_to_string(v, ', '), '');
end $$;
-- let go, and the lister was to be paid out of it: Finance decides
create function app.back_ask(p_id uuid) returns void language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; v_cents bigint; v_n text;
begin
  select * into b from app.payment_back where id = p_id;
  select sum(w.cents), string_agg(w.number, ', ' order by w.number) into v_cents, v_n from app.back_waits(b) w;
  if v_cents is null then return; end if;
  update app.payment_back set share = 'ask' where id = b.id;
  perform app.back_todo('payment-share:' || b.id, 'The payment of ' || b.reference || ' will not come. Does the lister still get $' || app.dollars(v_cents) || ' for ' || v_n || '?', 'Their payout waits. Decide it on Money, under Payments taken back.');
end $$;
create function app.back_decide(p_id uuid, p_pay boolean, p_why text) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; w record; x app.payout; v_cents bigint := 0; v_party uuid; v_lines jsonb := '[]'; v_still text; v_on date := app.toronto_today();
begin
  select * into b from app.payment_back where id = p_id for update;
  if b.id is null or b.share is distinct from 'ask' then raise exception 'That is decided already.' using errcode = 'P0001'; end if;
  perform 1 from app.payout z where z.reference = any (b.numbers) order by z.id for update;
  if not p_pay and exists (select 1 from app.payout z where z.reference = any (b.numbers) and z.status in ('held', 'failed', 'pending') and z.request_id is not null) then raise exception 'The bank has this payout already. An Admin cancels it on Payout approvals first.' using errcode = 'P0001'; end if;
  for w in select * from app.back_waits(b) order by number loop
    v_cents := v_cents + w.cents;
    select coalesce((select q.lister_id from app.rent_request q where q.number = w.number), (select o.lister_id from app.sale_order o where o.number = w.number), (select t.lister_id from app.tip t where t.number = w.number)) into v_party;
    if p_pay then
      if b.reference like 'AJX-%' then update app.rent_request set lister_earnings_cents = coalesce(lister_earnings_cents, 0) + w.cents where number = w.number; end if;
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('a', '5020', 'cents', app.ledger_base(w.cents, b.currency, v_on)), jsonb_build_object('a', case when b.reference like 'AJT-%' then '2200' else '2000' end, 'party', v_party, 'cents', -app.ledger_base(w.cents, b.currency, v_on)));
    else
      if b.reference not like 'AJX-%' then
        update app.rent_request set lister_earnings_cents = lister_earnings_cents - w.cents where number = w.number;
        update app.payment_back set cut = cut || jsonb_build_object(w.number, w.cents) where id = b.id;
        update app.sale_order set lister_earnings_cents = lister_earnings_cents - w.cents where number = w.number;
      end if;
      select * into x from app.payout where id = w.payout;
      if x.amount_cents > w.cents then update app.payout set amount_cents = amount_cents - w.cents, approved_by = null, approved_at = null, updated_at = now() where id = x.id;
      elsif x.id is not null then
        update app.payout set status = 'canceled', hold_reason = left('The customer''s payment never came' || coalesce(': ' || p_why, ''), 300), updated_at = now() where id = x.id;
        -- the rest of it paid the lister's fees
        if x.amount_cents < w.cents then perform app.back_todo('share-rest:' || x.id, 'Take $' || app.dollars(w.cents - x.amount_cents) || ' off the next payout of the lister of ' || w.number, 'Their earnings on it paid fees they owed us, and the customer''s payment never came.'); end if;
      end if;
    end if;
    -- it stands on no payment any more
    update app.payout set source_payment = null where id = w.payout and source_payment = b.payment_id;
  end loop;
  update app.payment_back set share = case when p_pay then 'pay' else 'keep' end where id = b.id;
  if p_pay and v_cents > 0 and app.setting_bool('ledger_on') then perform app.ledger_post('lister_cover:' || b.id, 'lister_cover', v_on, b.reference, 'The lister is paid although the payment of ' || b.reference || ' never came', v_lines, app.me()); end if;
  v_still := app.back_release(b.id, true);
  if v_still is not null then perform app.back_todo('payout-again:' || b.id, 'Lift the hold on the payout for ' || v_still, 'It was on hold because the payment of ' || b.reference || ' was taken back. That is decided now.'); end if;
  update app.todo set done_at = now() where subject = 'payment-share:' || b.id and done_at is null;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payment.lister_share', b.payment_id::text, jsonb_build_object('reference', b.reference, 'paid', p_pay, 'amount_cents', v_cents, 'reason', p_why));
  perform app.live_bump(array['requests']);
  return jsonb_build_object('ok', true, 'amount_cents', v_cents);
end $$;

-- p: do = back (taken back), move (to: another record), ref (bank_ref: its right bank reference), close (back_id: let go of what is open again), share (back_id, pay = true or false: the lister's part after that); reason.
-- No money moves: only what the books and the records say. What was paid out to the lister with it is held, or Finance is told.
create function app.d_payment_fix(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare y app.payment; q app.rent_request; b app.payment_back; i app.company_invoice; m app.claim; o app.sale_order; t app.tip; s app.instalment; x app.payout; j app.journal; w jsonb; v_do text := coalesce(p ->> 'do', ''); v_why text := nullif(btrim(left(coalesce(p ->> 'reason', ''), 300)), '');
  v_to text := upper(btrim(coalesce(p ->> 'to', ''))); v_bank text := upper(regexp_replace(coalesce(p ->> 'bank_ref', ''), '\s', '', 'g')); v_ref text; v_k text; v_numbers text[]; v_first uuid; v_title text; v_again boolean := false; v_in boolean := false; v_new uuid; v_target record; v_owed bigint; v_held text[] := '{}'; v_sent text[] := '{}'; v_mail app.bank_receipt; v_parts jsonb; v_gone text[] := '{}'; v_cents bigint; gone app.rent_request;
begin
  perform app.need_role('admin', 'finance');
  if v_do <> 'share' and length(coalesce(v_why, '')) < 5 then raise exception 'Say why it is put right.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('app.bank_receipt'));

  if v_do = 'share' then
    if coalesce(p ->> 'pay', '') not in ('true', 'false') then raise exception 'Choose what to do.' using errcode = 'P0001'; end if;
    return app.back_decide(app.uuid_of(p, 'back_id'), (p ->> 'pay')::boolean, v_why);
  end if;
  if v_do = 'close' then
    select z.reference into v_ref from app.payment_back z where z.id = app.uuid_of(p, 'back_id');
    perform app.payreq_lock(coalesce(v_ref, ''));
    select * into b from app.payment_back where id = app.uuid_of(p, 'back_id') for update;
    if b.id is null or b.settled_at is not null then raise exception 'That is settled already.' using errcode = 'P0001'; end if;
    v_k := split_part(b.reference, '-', 1);
    -- each record stops asking in its own way
    if v_k = 'AJM' then
      update app.instalment set status = 'cancelled' where number = b.reference and status in ('due', 'failed') returning * into s;
      update app.todo set done_at = now() where subject = 'instalment:' || s.id and done_at is null;
    elsif v_k = 'AJX' then
      select * into m from app.claim where number = b.reference for update;
      v_cents := greatest(m.collected_cents, coalesce(m.approved_cents, 0) - b.amount_cents);
      update app.claim set approved_cents = case when v_cents > 0 then v_cents else approved_cents end, status = case when v_cents > 0 then status else 'withdrawn' end where id = m.id;
      if v_cents <= m.collected_cents then update app.todo set done_at = now() where subject in ('claim-balance:' || m.id, 'claim-capture:' || m.id) and done_at is null; end if;
    elsif v_k = 'AJB' then update app.company_invoice set status = 'void' where number = b.reference and status = 'open';
    elsif v_k = 'AJD' then
      select * into q from app.rent_request where id = b.request_id for update;
      perform app.change_let(q.id, q.change_let_go + least(b.amount_cents, greatest(app.change_due_cents(q), 0)));
      perform app.change_credit_sync(q.id, app.me());
    end if;
    update app.payment_back set settled_at = now(), closed_why = v_why, closed_by = app.me() where id = b.id;
    update app.payment_request set status = 'canceled' where reference = b.reference and status = 'open';
    update app.todo set done_at = now() where subject in ('etransfer:' || b.reference, 'payment-back:' || b.reference) and done_at is null;
    perform app.back_ask(b.id);
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payment.let_go', b.payment_id::text, jsonb_build_object('reference', b.reference, 'amount_cents', b.amount_cents, 'reason', v_why));
    perform app.live_bump(array['requests']);
    return jsonb_build_object('ok', true, 'ask', exists (select 1 from app.payment_back z where z.id = b.id and z.share = 'ask'));
  end if;

  select * into y from app.payment where id = app.uuid_of(p, 'payment_id');
  if y.id is null then raise exception 'That payment was not found.' using errcode = 'P0001'; end if;
  v_ref := y.reference; v_k := split_part(v_ref, '-', 1);
  perform app.payreq_lock(v_ref); if v_to <> '' then perform app.payreq_lock(v_to); end if;
  select * into y from app.payment where id = y.id for update;
  if y.kind <> 'manual' then raise exception 'Only a payment that was recorded by hand or from a bank email is put right here. A card payment is refunded.' using errcode = 'P0001'; end if;
  if y.status <> 'succeeded' then raise exception 'This payment was taken back already.' using errcode = 'P0001'; end if;

  if v_do = 'ref' then
    if length(v_bank) not between 4 and 40 then raise exception 'Enter the bank''s reference number of the e-Transfer.' using errcode = 'P0001'; end if;
    if exists (select 1 from app.payment where upper(bank_ref) = v_bank and id <> y.id) then raise exception 'That e-Transfer is already recorded.' using errcode = 'P0001'; end if;
    if exists (select 1 from app.bank_receipt where payment_ref = y.id::text) then raise exception 'Its bank reference comes from the bank''s own email.' using errcode = 'P0001'; end if;
    update app.payment set bank_ref = v_bank, note = left('Bank reference ' || coalesce(y.bank_ref, 'empty') || ' was put right: ' || v_why || coalesce('. ' || y.note, ''), 500), updated_at = now() where id = y.id;
    insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payment.put_right', y.id::text, jsonb_build_object('reference', v_ref, 'bank_ref', jsonb_build_array(y.bank_ref, v_bank), 'reason', v_why));
    return jsonb_build_object('ok', true);
  elsif v_do not in ('back', 'move') then raise exception 'Choose what to do.' using errcode = 'P0001';
  end if;
  if y.refunded_cents > 0 or exists (select 1 from app.refund_ask a where a.payment_id = y.id and a.status not in ('declined')) then raise exception 'Part of this money was given back, so it cannot be taken back.' using errcode = 'P0001'; end if;
  if v_k not in ('AJ', 'AJC', 'AJM', 'AJE', 'AJX', 'AJD', 'AJS', 'AJT', 'AJB') then raise exception 'This payment added credit or a plan. Take that off first, then put the money right in Accounting.' using errcode = 'P0001'; end if;
  if v_do = 'move' then
    if v_to = v_ref then raise exception 'That is the same record.' using errcode = 'P0001'; end if;
    if y.method <> 'etransfer' or y.bank_ref is null then raise exception 'Only an e-Transfer with its bank reference is moved here. Take this one back, then record it where it belongs.' using errcode = 'P0001'; end if;
    select z.* into v_target from app.owed_open() z where z.ref = v_to;
    if v_target.ref is null then raise exception 'Nothing is open on %.', coalesce(nullif(v_to, ''), 'that record') using errcode = 'P0001'; end if;
    if v_target.cents <> y.captured_cents then raise exception '% is waiting for exactly $%, and this payment is $%.', v_to, app.dollars(v_target.cents), app.dollars(y.captured_cents) using errcode = 'P0001'; end if;
  end if;

  -- what it was for, and the rentals, order or tip whose payout stands on it
  if v_k = 'AJC' then
    select array_agg(r.number order by r.number) filter (where r.status <> 'cancelled'), (array_agg(r.id order by r.number) filter (where r.status <> 'cancelled'))[1], coalesce(array_agg(r.number order by r.number) filter (where r.status = 'cancelled'), '{}') into v_numbers, v_first, v_gone from app.cart_checkout c join app.cart_line l on l.cart_id = c.id join app.rent_request r on r.id = l.request_id where c.number = v_ref and r.payment_id = y.id;
    v_title := 'Cart ' || v_ref;
  elsif v_k = 'AJB' then
    select * into i from app.company_invoice where number = v_ref for update;
    select array_agg(r.number order by r.number) filter (where r.status <> 'cancelled'), (array_agg(r.id order by r.number) filter (where r.status <> 'cancelled'))[1], coalesce(array_agg(r.number order by r.number) filter (where r.status = 'cancelled'), '{}') into v_numbers, v_first, v_gone from app.rent_request r where r.company_invoice_id = i.id and r.payment_id = y.id;
    v_title := 'Invoice ' || v_ref;
  elsif v_k = 'AJS' then select * into o from app.sale_order where number = v_ref for update; v_numbers := array[v_ref]; v_title := o.title;
    if o.payment_id is distinct from y.id or o.status not in ('paid', 'handed_over', 'closed') then raise exception 'This order is returned or cancelled, so its money is settled on the order.' using errcode = 'P0001'; end if;
  elsif v_k = 'AJT' then select * into t from app.tip where number = v_ref for update; v_numbers := array[v_ref]; v_title := 'Tip ' || v_ref; v_first := t.request_id;
  else
    select * into q from app.rent_request where id = case when v_k = 'AJ' then (select r.id from app.rent_request r where r.number = v_ref) else app.owed_request(v_ref) end;
    v_numbers := array[q.number]; v_first := q.id; v_title := (select l.title from app.listing l where l.id = q.listing_id);
  end if;
  v_numbers := coalesce(v_numbers, '{}');
  -- of a cart or an invoice the part that still runs is asked again; a cancelled rental on it is not, and its payout waits for a person
  if (v_k in ('AJC', 'AJB') and cardinality(v_numbers) = 0 and cardinality(v_gone) > 0) or exists (select 1 from app.rent_request r where r.number = any (v_numbers) and r.status = 'cancelled') then
    raise exception 'The rental was cancelled, so its money is settled with the cancellation.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.rental_change d join app.rent_request r on r.id = d.request_id where r.number = any (v_numbers) and d.hand_cents <> 0) then raise exception 'Money for this rental was given back by hand after a price change. Ask an Admin to put it right in Accounting.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.payment_back z where z.reference = v_ref and z.settled_at is null) then raise exception 'An earlier payment of % is still open. Settle that first.', v_ref using errcode = 'P0001'; end if;
  perform 1 from app.payout z where z.reference = any (v_numbers || v_gone) order by z.id for update;
  if exists (select 1 from app.payout z where z.reference = any (v_numbers || v_gone) and z.status = 'sending') then raise exception 'The lister is being paid right now. Look again in 10 minutes.' using errcode = 'P0001'; end if;

  -- the payment itself, its link and its bank email
  update app.payment set status = 'canceled', bank_ref = null, note = left('Taken back: ' || v_why || coalesce('. ' || y.note, ''), 500), updated_at = now() where id = y.id;
  select f.parts into v_parts from app.payment_request f where f.payment_id = y.id and f.parts is not null limit 1;
  update app.payment_request set status = case when v_k = 'AJT' then 'expired' else 'canceled' end, payment_id = null, settled_at = null, sent_at = null where payment_id = y.id;
  update app.payment_request set status = 'canceled' where reference = v_ref and status = 'open';
  -- each record owes again in its own way
  if v_k = 'AJ' then v_again := true; update app.rent_request set payment_id = null, paid_at = null where id = q.id and payment_id = y.id;
  elsif v_k = 'AJC' then v_again := true; update app.cart_checkout set payment_id = null where number = v_ref; update app.rent_request set payment_id = null, paid_at = null where number = any (v_numbers || v_gone) and payment_id = y.id;
  elsif v_k = 'AJE' then v_again := true; update app.rental_extension set payment_id = null where number = v_ref;
  elsif v_k = 'AJS' then v_again := true; update app.sale_order set payment_id = null, paid_at = null where id = o.id;
  elsif v_k = 'AJT' then update app.tip set status = 'open', payment_id = null, paid_at = null where id = t.id;
  elsif v_k = 'AJM' then
    update app.instalment set status = 'failed', payment_id = null, shown = true, tries = greatest(tries, coalesce(app.setting_int('instalment_max_tries'), 3)), error = 'The payment was taken back.' where number = v_ref and payment_id = y.id returning * into s;
    -- no card is charged for it by itself: this To do keeps it open for the renter (app.owed_cents)
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Monthly payment ' || s.seq || ' of rental ' || q.number || ' was taken back and is open again', 1, 'request', 'instalment_failed', 'finance', '/staff/requests/' || q.id, 'instalment:' || s.id) on conflict (subject) where done_at is null do nothing;
  elsif v_k = 'AJX' then
    update app.claim set collected_cents = greatest(collected_cents - y.captured_cents, 0), extra_payment_id = case when extra_payment_id = y.id then null else extra_payment_id end where number = v_ref returning * into m;
    update app.rent_request set lister_earnings_cents = greatest(coalesce(lister_earnings_cents, 0) - y.captured_cents, 0) where id = q.id;
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Charge ' || v_ref || ': the payment of $' || app.dollars(y.captured_cents) || ' was taken back. The renter can pay it from their rental page', 1, 'claim', 'claim_balance', 'finance', '/staff/claims/' || m.id, 'claim-balance:' || m.id) on conflict (subject) where done_at is null do nothing;
    -- does the lister have it, or is it in a payout: carried over from the last time, paid by hand (the To do is done), or part of a payout made after it
    v_in := coalesce((select k.in_payout from app.payment_back k where k.settled_payment = y.id order by k.at desc limit 1), false);
    if not v_in and app.todo_open('claim-payout:' || m.id) then
      -- asked for, not paid yet: the lister does not get it now
      update app.todo set done_at = case when title ~ ' and [0-9.,]+$' then null else now() end, title = case when title ~ ' and [0-9.,]+$' then left(title || '. Not the ' || app.dollars(y.captured_cents) || ' that was taken back', 300) else title end where subject = 'claim-payout:' || m.id and done_at is null;
    elsif not v_in then
      v_in := exists (select 1 from app.todo z where z.subject = 'claim-payout:' || m.id and z.done_at >= y.created_at) or exists (select 1 from app.payout z where z.id = q.payout_id and z.created_at >= y.created_at and z.status <> 'canceled');
    end if;
    -- a payout that does not hold it goes on
    if not v_in then v_numbers := '{}'; end if;
  elsif v_k = 'AJD' then perform app.change_put(q.id, v_parts);
  elsif v_k = 'AJB' then
    -- due again from today, so the reminders start over
    update app.company_invoice set status = 'open', paid_at = null, payment_id = null, reminded_at = null, overdue_at = null, due_on = greatest(due_on, app.toronto_today() + coalesce(app.setting_int('business_remind_days'), 3)),
      total_cents = greatest(total_cents - coalesce((select sum(app.invoice_cents(r)) from app.rent_request r where r.number = any (v_gone)), 0), 0), tax_cents = greatest(tax_cents - coalesce((select sum(r.tax_cents) from app.rent_request r where r.number = any (v_gone)), 0), 0) where id = i.id;
    update app.rent_request set payment_id = null, paid_at = null where company_invoice_id = i.id and payment_id = y.id;
  end if;
  insert into app.payment_back (payment_id, reference, party_id, request_id, numbers, title, amount_cents, currency, again, in_payout, method, bank_ref, reason, moved_to, staff_id)
    values (y.id, v_ref, y.party_id, v_first, v_numbers, v_title, y.captured_cents, upper(coalesce(q.currency, i.currency, o.currency, t.currency, (select r.currency from app.rent_request r where r.id = v_first), y.currency)), v_again, v_in, y.method, y.bank_ref, v_why, nullif(v_to, ''), app.me()) returning * into b;
  -- the reminders count from today
  delete from app.rental_chase g where g.what = 'balance' and g.request_id in (select r.id from app.rent_request r where r.number = any (v_numbers));

  -- the lister: nothing goes out on money that is not there
  w := app.back_hold(b.id, v_why);
  select array(select jsonb_array_elements_text(w -> 'held')), array(select jsonb_array_elements_text(w -> 'sent')) into v_held, v_sent;
  if cardinality(v_held) > 0 then perform app.back_todo('payment-back:' || v_ref, 'The payout for ' || array_to_string(v_held, ', ') || ' is on hold: the payment of ' || v_ref || ' was taken back', 'It can go out after the money is recorded again. Lift the hold on Money then.'); end if;
  if v_k = 'AJC' then
    -- a rental of the cart that was not waiting any more when it was paid: its part is not given back out of money that did not come
    for gone in select r.* from app.cart_checkout c join app.cart_line l on l.cart_id = c.id join app.rent_request r on r.id = l.request_id where c.number = v_ref and r.number <> all (v_numbers || v_gone) order by r.number loop
      update app.todo set done_at = now() where subject = 'refund_hand:' || gone.id and done_at is null and title like '% when cart ' || v_ref || ' was paid';
      if not found and exists (select 1 from app.todo z where z.subject = 'refund_hand:' || gone.id and z.title like '% when cart ' || v_ref || ' was paid') then
        perform app.back_todo('refund-given:' || gone.id, 'Money was given back for rental ' || gone.number || ', and the payment of ' || v_ref || ' was taken back', 'Look at what went back to the customer, and get it back if it did.'); end if;
    end loop;
  end if;
  for gone in select r.* from app.rent_request r where r.number = any (v_gone) order by r.number loop
    -- nothing is given back out of money that did not come
    update app.todo set done_at = now() where subject in ('refund_hand:' || gone.id, 'company_credit:' || gone.id) and done_at is null;
    if not found and exists (select 1 from app.todo z where z.subject in ('refund_hand:' || gone.id, 'company_credit:' || gone.id)) then
      perform app.back_todo('refund-given:' || gone.id, 'Money was given back for the cancelled rental ' || gone.number || ', and the payment of ' || v_ref || ' was taken back', 'Look at what went back to the customer, and get it back if it did.'); end if;
    if coalesce(gone.lister_earnings_cents, 0) > 0 then
      insert into app.payment_back (payment_id, reference, party_id, request_id, numbers, title, amount_cents, currency, again, method, bank_ref, reason, staff_id, settled_at, closed_why)
        values (y.id, v_ref, y.party_id, gone.id, array[gone.number], left('Cancelled rental ' || gone.number, 300), greatest(app.invoice_cents(gone), 1), upper(gone.currency), false, y.method, y.bank_ref, v_why, app.me(), now(), 'The rental was cancelled.') returning id into v_new;
      w := app.back_hold(v_new, v_why); v_new := null;
      v_held := v_held || array(select jsonb_array_elements_text(w -> 'held')); v_sent := v_sent || array(select jsonb_array_elements_text(w -> 'sent'));
      perform app.back_ask((select z.id from app.payment_back z where z.payment_id = y.id and z.request_id = gone.id and z.settled_at is not null order by z.at desc limit 1));
    end if;
  end loop;
  -- a tip is a gift: nobody owes it. The row stays open only while a payout waits on it
  if v_k = 'AJT' and cardinality(v_held) = 0 then update app.payment_back set settled_at = now(), closed_why = 'A tip is not owed.' where id = b.id; end if;

  -- the books: what was posted is turned round today, in the open month
  select * into j from app.journal where source_key = 'pay:' || y.id;
  if j.id is not null then
    -- its own kind: the tax report counts it, unlike a correction of a wrong entry
    perform app.ledger_post('payback:' || y.id, 'payment_reversal', app.toronto_today(), j.ref, 'Payment of ' || v_ref || ' was taken back: ' || v_why, (select jsonb_agg(jsonb_build_object('a', l.account_code, 'party', l.party_id, 'cents', l.credit_cents - l.debit_cents)) from app.journal_line l where l.journal_id = j.id), app.me());
  end if;

  if v_do = 'move' then
    v_new := app._bank_record(v_to, y.captured_cents, (y.created_at at time zone 'America/Toronto')::date, y.bank_ref, app.me())::uuid;
    update app.payment set note = left('Moved from ' || v_ref || ': ' || v_why || coalesce('. ' || note, ''), 500) where id = v_new;
    update app.bank_receipt set payment_ref = v_new::text, item = v_to, payer_of = app._bank_name(v_target.names[1]) where payment_ref = y.id::text;
  else
    -- the bank's email waits again, and only a person settles it now
    update app.bank_receipt set status = 'new', payment_ref = null, item = null, how = null, payer_of = null, settled_by = null, settled_at = null, asked_at = now(), notices = null, note = left('Taken back from ' || v_ref || ': ' || v_why, 500) where payment_ref = y.id::text returning * into v_mail;
    if v_mail.id is not null then perform app._bank_todo(v_mail.id::text, 'Record the e-Transfer of $' || app.dollars(v_mail.amount_cents) || ' again, or close it.', 'It was taken back from ' || v_ref || ': ' || v_why); end if;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'payment.put_right', y.id::text, jsonb_build_object('reference', v_ref, 'amount_cents', y.captured_cents, 'to', nullif(v_to, ''), 'payment', v_new, 'reason', v_why));
  perform app.act('money', '$' || app.dollars(y.captured_cents) || ' was taken back on ' || v_ref || coalesce(' and recorded on ' || nullif(v_to, ''), ''), coalesce('/staff/requests/' || v_first, '/staff/money'), 'changed', 'payment', y.id::text);
  perform app.live_bump(array['requests']);
  w := app.payment_fix_who(v_ref, y.party_id);
  select z.cents into v_owed from app.owed_open() z where z.ref = v_ref;
  return jsonb_build_object('ok', true, 'held', to_jsonb(v_held), 'sent', to_jsonb(v_sent), 'notices', case when w ->> 'email' is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('code', 'renter_payment_corrected', 'to', jsonb_build_array(w ->> 'email'), 'data', jsonb_build_object(
    'first', w -> 'first', 'reference', v_ref, 'title', v_title, 'amount_cents', y.captured_cents, 'currency', b.currency, 'owed_cents', case when v_k = 'AJT' then 0 else coalesce(v_owed, 0) end, 'path', coalesce((select z.path from app.owed_open() z where z.ref = v_ref), '/account')))) end);
end $$;

-- ---- paid again
create function app.payment_back_settle() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; v_held text;
begin
  for b in select * from app.payment_back z where z.settled_at is null and z.payment_id <> new.id and (z.reference = new.reference
      -- the rest after a changed price is one amount, whichever number it is paid on
      or (new.reference like 'AJD-%' and z.reference like 'AJD-%' and z.request_id = (select c.request_id from app.rental_change c where c.number = new.reference) and (select app.change_due_cents(q) from app.rent_request q where q.id = z.request_id) <= 0)) order by z.at for update loop
    if b.again then
      if new.captured_cents < app.back_owed(b.reference) or app.back_owed(b.reference) = 0 then perform app.paid_for_nothing(new.reference, new.id); return null; end if;
      if b.reference like 'AJE-%' then update app.rental_extension set payment_id = new.id where number = b.reference;
      elsif b.reference like 'AJS-%' then update app.sale_order set payment_id = new.id, paid_at = now() where number = b.reference;
      else
        update app.cart_checkout set payment_id = new.id where number = b.reference;
        update app.rent_request set payment_id = new.id, paid_at = now(), paid_notice_at = coalesce(paid_notice_at, now()), payment_mode = case when new.kind = 'manual' then 'manual' else 'card' end where number = any (b.numbers) and status <> 'cancelled' and payment_id is null;
      end if;
    end if;
    update app.payment_back set settled_at = now(), settled_payment = new.id where id = b.id;
    update app.payout set source_payment = new.id, updated_at = now() where source_payment = b.payment_id and reference = any (b.numbers);
    update app.todo set done_at = now() where subject in ('payment-back:' || b.reference, 'payout-sent:' || b.id) and done_at is null;
    v_held := app.back_release(b.id, false);
    if v_held is not null then perform app.back_todo('payout-again:' || b.id, b.reference || ' is paid again: lift the hold on the payout for ' || v_held, 'It was on hold because the first payment was taken back.'); end if;
  end loop;
  return null;
end $$;
-- a rental that is cancelled owes nothing any more: what was taken back on it ends, and a cart or an invoice asks only for the rest
create function app.payment_back_cancelled() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; v text[];
begin
  for b in select * from app.payment_back z where z.settled_at is null and new.number = any (z.numbers) and split_part(z.reference, '-', 1) not in ('AJX', 'AJT') for update loop
    v := array_remove(b.numbers, new.number);
    if cardinality(v) > 0 then
      update app.payment_back set numbers = v, request_id = (select r.id from app.rent_request r where r.number = any (v) order by r.number limit 1) where id = b.id;
    else
      update app.payment_back set settled_at = now(), closed_why = 'The rental was cancelled.' where id = b.id;
      update app.todo set done_at = now() where subject in ('etransfer:' || b.reference, 'payment-back:' || b.reference) and done_at is null;
    end if;
    update app.payment_request set status = 'canceled' where reference = b.reference and status = 'open';
  end loop;
  return null;
end $$;
create trigger payment_back_cancelled after update of status on app.rent_request for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled') execute function app.payment_back_cancelled();
create trigger payment_back_settle after insert or update of status on app.payment for each row when (new.status = 'succeeded' and new.kind in ('charge', 'manual')) execute function app.payment_back_settle();
-- the receipt of what was paid again
create function app.payment_back_receipt() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  update app.payment_request f set notices = (select jsonb_build_array(jsonb_build_object('code', 'renter_balance_paid', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'title', b.title, 'id', b.request_id,
      'number', coalesce(b.numbers[1], b.reference), 'reference', b.reference, 'amount_cents', new.amount_cents, 'currency', b.currency, 'how', app.paid_how(new.payment_id), 'path', case when b.request_id is null then '/account/orders' end)))
    from app.payment_back b join app.account a on a.id = b.party_id where b.settled_payment = new.payment_id and b.again)
   where f.id = new.id and exists (select 1 from app.payment_back b where b.settled_payment = new.payment_id and b.again);
  return null;
end $$;
create trigger payment_request_back_paid after update of status on app.payment_request for each row when (new.status = 'paid' and old.status is distinct from 'paid') execute function app.payment_back_receipt();
select pg_temp.patch_fn('app.rental_plan_paid()'::regprocedure, $o$where number = new.reference and payment_id = new.payment_id;$o$, $n$where number = new.reference and payment_id = new.payment_id and not exists (select 1 from app.payment_back b where b.settled_payment = new.payment_id);$n$);
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$  select * into q from app.rent_request where id = app.owed_request(new.reference) for update;$o$, $n$  if exists (select 1 from app.payment_back b where b.settled_payment = new.payment_id and b.again) then return null; end if;  -- the days were added when it was paid first
  select * into q from app.rent_request where id = app.owed_request(new.reference) for update;$n$);
-- a charge that is part of a payout on hold is not paid to the lister a second time
select pg_temp.patch_fn('app.owed_paid()'::regprocedure, $o$      if q.payout_id is not null then$o$, $n$      if q.payout_id is not null and not exists (select 1 from app.payment_back b where b.settled_payment = y.id and b.in_payout) then$n$);

-- ---- the payout waits
create function app.payout_back_guard() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if exists (select 1 from app.payment_back b where b.share = 'ask' and new.reference = any (b.numbers)) then raise exception 'The payment for % will not come. Decide on Money, under Payments taken back, if the lister is still paid.', new.reference using errcode = 'P0001'; end if;
  if app.back_open(new.reference) then raise exception 'The payment for % was taken back. Record the money first, then pay the lister.', new.reference using errcode = 'P0001'; end if;
  -- this hold is over, so it says nothing about a later one
  update app.payment_back set held = held - new.id::text where held ? new.id::text;
  return new;
end $$;
create trigger payout_back_new before insert on app.payout for each row execute function app.payout_back_guard();
create trigger payout_back_go before update of status on app.payout for each row when (new.status in ('pending', 'sending', 'sent') and old.status in ('held', 'failed', 'pending') and new.status is distinct from old.status) execute function app.payout_back_guard();
select pg_temp.patch_fn('app.lister_withdraw(uuid)'::regprocedure, $o$payment_id is not null and payout_id is null$o$, $n$(payment_id is not null or app.back_decided(number)) and not app.back_open(number) and payout_id is null$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$where q.lister_id = p_lister and q.payment_id is not null and ($o$, $n$where q.lister_id = p_lister and (q.payment_id is not null or app.back_open(q.number) or app.back_decided(q.number)) and ($n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$case when app.change_due_cents(q) > 0 then 'pending'$o$, $n$case when app.change_due_cents(q) > 0 or app.back_open(q.number) then 'pending'$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$and o.paid_at is not null$o$, $n$and (o.paid_at is not null or app.back_open(o.number) or app.back_decided(o.number))$n$);
select pg_temp.patch_fn('app.lister_balance(uuid)'::regprocedure, $o$when o.status in ('paid', 'handed_over', 'return_asked') then 'pending'$o$, $n$when o.status in ('paid', 'handed_over', 'return_asked') or (o.payout_id is null and app.back_open(o.number)) then 'pending'$n$);

-- ---- it owes again everywhere
select pg_temp.patch_fn('app.owed_cents(text)'::regprocedure, $o$  end, 0)::bigint$o$, $n$  end, 0)::bigint + app.back_owed(p_ref)$n$);
select pg_temp.patch_fn('app.owed_rows(uuid, uuid)'::regprocedure, $o$where p_request is null and i.status = 'open' and i.total_cents > 0$o$, $n$where p_request is null and i.status = 'open' and i.total_cents > 0
    -- its payment was taken back
    union all select coalesce(b.request_id, b.id), null, 'again', b.reference, app.back_owed(b.reference), b.currency, (b.at at time zone 'America/Toronto')::date, b.title from app.payment_back b where b.party_id = p_account and b.again and b.settled_at is null and (p_request is null or b.request_id = p_request)$n$);
select pg_temp.patch_fn('app.balances_owed()'::regprocedure, $o$           or exists (select 1 from app.rental_change d where d.request_id = q.id and d.settles))$o$, $n$           or exists (select 1 from app.rental_change d where d.request_id = q.id and d.settles) or exists (select 1 from app.payment_back b where b.request_id = q.id and b.again and b.settled_at is null))$n$);
select pg_temp.patch_fn('app.balances_owed()'::regprocedure, $o$'charge', 'change')$o$, $n$'charge', 'change', 'again')$n$);
create function app.back_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', f.reference, 'kind', 'owed', 'title', b.title, 'amount_cents', f.amount_cents, 'currency', b.currency, 'status', f.status, 'request_id', b.request_id, 'still_cents', app.back_owed(f.reference), 'sent', f.sent_at is not null)
    from app.payment_request f join app.payment_back b on b.reference = f.reference and b.again and f.created_at >= b.at where f.token_sha256 = p ->> 'token_sha256' and f.status <> 'canceled' order by b.at desc limit 1 $$;
select pg_temp.patch_fn('app.api_owed_view(jsonb)'::regprocedure, $o$where f.token_sha256 = p ->> 'token_sha256'$o$, $n$where f.token_sha256 = p ->> 'token_sha256' and app.back_view(p) is null
  union all select app.back_view(p) where app.back_view(p) is not null$n$);
select pg_temp.patch_fn('app.api_pay_view(jsonb)'::regprocedure, $o$where f.token_sha256 = p ->> 'token_sha256'$o$, $n$where f.token_sha256 = p ->> 'token_sha256' and app.back_view(p) is null$n$);
create function app.back_begin(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare b app.payment_back; r app.account; v_id uuid; v_cents bigint;
begin
  perform app.payreq_lock(p ->> 'reference');
  select * into b from app.payment_back where reference = p ->> 'reference' and again and settled_at is null and party_id = app.uuid_of(p, 'account_id') for update;
  if b.id is null then raise exception 'That payment was not found.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  v_cents := app.back_owed(b.reference);
  if v_cents <= 0 or app.transfer_reported(array[b.reference]) then return jsonb_build_object('request_id', b.request_id, 'nothing', true); end if;
  update app.payment_request set status = 'canceled' where status = 'open' and reference = b.reference;
  select * into r from app.account where id = b.party_id;
  insert into app.payment_request (token_sha256, reference, party_id, kind, amount_cents, reason, expires_at) values (p ->> 'token_sha256', b.reference, r.id, 'charge', v_cents, left(b.title, 300), now() + interval '2 hours') returning id into v_id;
  return jsonb_build_object('payreq_id', v_id, 'request_id', b.request_id, 'reference', b.reference, 'amount_cents', v_cents, 'kind', 'charge', 'plan', 'full', 'currency', lower(b.currency), 'title', b.title,
    'party', jsonb_build_object('id', r.id, 'email', r.email, 'name', r.name), 'customer_id', (select customer_id from app.payment_customer where party_id = r.id));
end $$;
select pg_temp.patch_fn('app.api_owed_begin(jsonb)'::regprocedure, $o$begin
  select * into q$o$, $n$begin
  if app.back_owed(v_ref) > 0 then return app.back_begin(p); end if;
  select * into q$n$);
select pg_temp.patch_fn('app.rental_ready(app.rent_request, text)'::regprocedure, $o$app.change_due_cents(q) > 0 as rest)$o$, $n$app.change_due_cents(q) > 0 or app.back_due(q.number) as rest)$n$);
select pg_temp.patch_fn('app.rental_ready(app.rent_request, text)'::regprocedure, $o$when f.rest then 'The price changed after it was paid, and the rest is still open.'$o$, $n$when app.back_due(q.number) then 'A payment was taken back, so it is open again.' when f.rest then 'The price changed after it was paid, and the rest is still open.'$n$);
select pg_temp.patch_fn('app.deposit_blockers(uuid)'::regprocedure, $o$    union all select 3, 'cash',$o$, $n$    union all select 2, 'owed', 'A payment was taken back and is not paid again', null, min(k.at), null from app.payment_back k join app.rent_request r on r.number = any (k.numbers) or r.id = k.request_id where r.id = p_request and r.status <> 'cancelled' and k.settled_at is null having count(*) > 0
    union all select 3, 'cash',$n$);
select pg_temp.patch_fn('app.d_request_change(jsonb)'::regprocedure, $o$  v_paid := q.status not in ('offered', 'accepted') and$o$, $n$  if app.back_due(q.number) then raise exception 'A payment on this rental was taken back. Record the money again first, then change the price.' using errcode = 'P0001'; end if;
  v_paid := q.status not in ('offered', 'accepted') and$n$);
-- an order whose payment was taken back: it is not handed over, and there is nothing to refund
select pg_temp.patch_fn('app.api_sale_act(jsonb)'::regprocedure, $o$    update app.sale_order set status = 'handed_over'$o$, $n$    if app.back_owed(o.number) > 0 then raise exception 'We are checking the payment of this order. Wait with the handover until it says paid.' using errcode = 'P0001'; end if;
    update app.sale_order set status = 'handed_over'$n$);
create function app.sale_unpaid(o app.sale_order) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select o.payment_id is null and exists (select 1 from app.payment_back b where b.reference = o.number and b.again and b.settled_payment is null) $$;
-- the email to the buyer then promises no refund
select pg_temp.patch_fn('app.api_sale_act(jsonb)'::regprocedure, $o$'total_cents', o.total_cents, 'currency', o.currency$o$, $n$'total_cents', o.total_cents, 'unpaid', app.sale_unpaid(o), 'currency', o.currency$n$);
select pg_temp.patch_fn('app.d_sale_resolve(jsonb)'::regprocedure, $o$'total_cents', o.total_cents, 'currency', o.currency$o$, $n$'total_cents', o.total_cents, 'unpaid', app.sale_unpaid(o), 'currency', o.currency$n$);
select pg_temp.patch_fn('app.sale_refund(app.sale_order, text)'::regprocedure, $o$begin
$o$, $n$begin
  -- its money was taken back and did not come again, asked for or let go: there is nothing to refund, and the question ends with the order
  if app.sale_unpaid(o) then
    if not exists (select 1 from app.payout z where z.reference = o.number) then
      update app.todo t set done_at = now() from app.payment_back b where b.reference = o.number and t.done_at is null and t.subject in ('payment-share:' || b.id, 'payment-back:' || b.reference, 'etransfer:' || b.reference);
      update app.payment_back set settled_at = coalesce(settled_at, now()), closed_why = coalesce(closed_why, 'The order was cancelled.'), share = nullif(share, 'ask') where reference = o.number and again and settled_payment is null;
    end if;
    return;
  end if;
$n$);

-- ---- receipts say how the money came in
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$'wallet_cents', r.wallet_cents, 'plan', r.payment_plan,$o$, $n$'wallet_cents', r.wallet_cents, 'how', app.paid_how(r.payment_id), 'plan', r.payment_plan,$n$);
select pg_temp.patch_fn('app.owed_receipt(app.rent_request, text, bigint)'::regprocedure, $o$'amount_cents', p_cents,$o$, $n$'amount_cents', p_cents, 'how', app.paid_how((select y.id from app.payment y where y.reference = p_ref and y.kind in ('charge', 'manual') and y.status = 'succeeded' order by y.created_at desc limit 1)),$n$);
select pg_temp.patch_fn('app.api_instalment_result(jsonb)'::regprocedure, $o$'seq', i.seq, 'due_on', i.due_on,$o$, $n$'seq', i.seq, 'how', case when v_ok then app.paid_how(i.payment_id) end, 'due_on', i.due_on,$n$);
select pg_temp.patch_fn('app.api_tick_market(jsonb)'::regprocedure, $o$'qty', r.qty, 'total_cents', r.total_cents,$o$, $n$'qty', r.qty, 'how', app.paid_how(r.payment_id), 'total_cents', r.total_cents,$n$);
select pg_temp.patch_fn('app.api_tick_market(jsonb)'::regprocedure, $o$'number', r.number, 'total_cents', r.total_cents, 'currency', r.currency,
      'rentals',$o$, $n$'number', r.number, 'how', app.paid_how(r.payment_id), 'total_cents', r.total_cents, 'currency', r.currency,
      'rentals',$n$);
select pg_temp.patch_fn('app.d_company_paid(jsonb)'::regprocedure, $o$'id', i.id, 'total_cents', i.total_cents, 'currency', i.currency))));$o$, $n$'id', i.id, 'how', app.paid_how(v_pay), 'total_cents', i.total_cents, 'currency', i.currency))));$n$);

-- ---- the staff page
select pg_temp.patch_fn('app.d_etransfers(jsonb)'::regprocedure, $o$'plan', x.plan)$o$, $n$'plan', x.plan, 'declined_at', x.declined_at, 'declined_why', x.declined_why)$n$);
select pg_temp.patch_fn('app.d_etransfers(jsonb)'::regprocedure, $o$x.intent_id is null));$o$, $n$x.intent_id is null),
    -- what a person or a bank email recorded, which Finance can put right
    'recorded', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'reference', y.reference, 'payer', a.name, 'amount_cents', y.amount_cents, 'method', y.method, 'bank_ref', y.bank_ref, 'note', y.note, 'at', y.created_at, 'by', s.name, 'from_email', exists (select 1 from app.bank_receipt b where b.payment_ref = y.id::text)) order by y.created_at desc), '[]'::jsonb)
      from (select * from app.payment where kind = 'manual' and status = 'succeeded' and refunded_cents = 0 order by created_at desc limit 60) y left join app.account a on a.id = y.party_id left join app.staff s on s.id = y.recorded_by),
    'back', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'reference', b.reference, 'title', b.title, 'payer', a.name, 'amount_cents', b.amount_cents, 'currency', b.currency, 'owed_cents', case when b.settled_at is null then app.back_left(b.reference) else 0 end, 'share', b.share, 'share_cents', case when b.share = 'ask' then (select sum(w.cents) from app.back_waits(b) w) end, 'reason', b.reason, 'moved_to', b.moved_to, 'bank_ref', b.bank_ref, 'at', b.at, 'by', s.name,
        'settled_at', b.settled_at, 'paid_again', b.settled_payment is not null, 'closed_why', b.closed_why, 'request_id', b.request_id) order by b.settled_at is not null and b.share is distinct from 'ask', b.at desc), '[]'::jsonb)
      from (select * from app.payment_back order by settled_at is not null and share is distinct from 'ask', at desc limit 60) b left join app.account a on a.id = b.party_id left join app.staff s on s.id = b.staff_id));$n$);
create function app.d_bank_receipts(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$ select app.bank_receipt_list(app.me()) $$;
create function app.d_bank_receipt_settle(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'finance');
  return app.bank_receipt_settle(p, app.me());
end $$;
create function app.d_bank_receipt_switch(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
begin
  perform app.bank_receipt_switch(coalesce(p ->> 'on', '') in ('true', 'on'), app.me());
  return jsonb_build_object('ok', true);
end $$;
insert into app.door_allow (call, name) values ('staff_read', 'bank_receipts'), ('staff_do', 'bank_receipt_settle'), ('staff_do', 'bank_receipt_switch'), ('staff_do', 'etransfer_declined'), ('staff_do', 'payment_fix');
insert into app.door_area (name, area) values ('bank_receipts', 'payments'), ('bank_receipt_settle', 'payments'), ('bank_receipt_switch', 'payments'), ('etransfer_declined', 'payments'), ('payment_fix', 'payments');
insert into app.door_role (name, roles) values ('bank_receipts', '{finance}'), ('bank_receipt_settle', '{finance}'), ('bank_receipt_switch', '{finance}'), ('etransfer_declined', '{finance}'), ('payment_fix', '{finance}');

-- ---- who may call what: the site reaches these through the two doors, and the minute job and the mail route the five named last
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and (p.proname like '\_bank\_%' or p.proname like 'bank\_receipt\_%' or p.proname like 'payment\_back\_%' or p.proname like 'd\_bank\_receipt%'
      or p.proname in ('_mail_numbers', 'back_owed', 'back_open', 'back_due', 'back_decided', 'back_left', 'back_share', 'back_waits', 'back_hold', 'back_release', 'back_ask', 'back_decide', 'change_let', 'change_gap_cents', 'paid_how', 'back_todo', 'owed_open', 'owed_party', 'sale_unpaid', 'd_etransfer_declined', 'payment_fix_who', 'd_payment_fix', 'payout_back_guard', 'back_view', 'back_begin')) loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;
end $$;
insert into app.push_code (code, topic, urgent, why) values ('renter_etransfer_declined', 'money', false, null), ('renter_payment_corrected', 'money', false, null);
grant execute on function app.bank_receipt_take(jsonb), app.bank_receipt_tick(), app.bank_receipt_ai_due(), app.bank_receipt_ai_said(jsonb), app.bank_receipt_notices() to service_role;
update app.schema_marker set version = 273, applied_at = now();
