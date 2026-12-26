-- 0249 Every reply goes code, the website's AI, the agents, a person (REQ-142), and six ways a customer was missed are closed (REQ-143).
-- The kit's sql/answer-order, six-misses and refund-once.sql.tmpl.
-- Test: db/tests/99_zzzzzzzzzzzzzzzzzzzzzzz_agents_always.sql, at its end.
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

-- Every automatic answer goes code, then the website's AI, then the agents, then a person (kit 0.111.0, REQ-142). Apply after
-- agents-always-answer, with pg_temp.patch_fn (patch-fn.sql.tmpl) in front.
--   1. app.site_words_error(body): the money and promise check of the agents, for the words of the website's AI in the live chat.
--   2. The step site_call {id}: before an agent starts, the site asks how this item is answered: the message tool, its arguments and the
--      records to open first. The site then sends its own answer through that tool, so every check of an agent's message holds for it too.
--      A live chat is left out: there the code and the website's AI had their turn when the message came in.

-- why these words may not go out, or null. Without an item there are no records: a rule about money back is left to an agent. The amounts, the numbers
-- and the word free are taken out for the second check only: site-ai.ts has already found each of them in our facts
create function app.site_words_error(p_body text) returns text
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select case when coalesce(btrim(p_body), '') = '' then 'No words.' when p_body ~ '(\d[\s().-]{0,3}){9,}\d' then 'A phone number.' else coalesce(app._agent_promise_error(null::uuid, p_body),
    app._agent_text_error(null::uuid, regexp_replace(p_body, '((us|ca|c)?[$€£]\s?|\m(cad|usd|usdt|usdc|eur|gbp)\s?)?\d[\d.,:]*(\s?([$€£%]|(canadian |us )?dollars?\M|bucks?\M|(cad|usd|usdt|usdc|euros?|eur|gbp|pounds?|per\s?cent)\M))?|\m(free|complimentary|gratuit\w*|(no|zero|without|sans) (\w+ )?(charge|cost|fees?|frais))\M', ' it ', 'gi'))) end $$;

create function app._agent_site_call(p_item app.agent_item) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('tool', t.tool, 'body_key', t.body_key, 'kind', p_item.kind, 'args', h.args,
    'reads', (select jsonb_agg(jsonb_build_object('tool', x.tool, 'args', case when cardinality(x.required) = 1 then jsonb_build_object(x.required[1], h.args -> t.target_key) else '{}'::jsonb end) order by n.i)
                from unnest(t.needs) with ordinality n(tag, i)
                cross join lateral (select r.tool, r.required from app.agent_tool r where r.role = p_item.role and r.tag = n.tag and r.call like '%\_read' and cardinality(r.required) <= 1
                                     order by cardinality(r.required) desc, r.tool limit 1) x))
    from app._agent_hold_call(p_item) h join app.agent_tool t on t.role = p_item.role and t.tool = h.tool
   where p_item.source = 'inbox' and p_item.source_ref not like 'chat:%' and p_item.source_ref not like '%@decided-%'
     and (select count(*) from unnest(t.needs) n(tag) where exists (select 1 from app.agent_tool r where r.role = p_item.role and r.tag = n.tag and r.call like '%\_read' and cardinality(r.required) <= 1)) = cardinality(t.needs)
     and not exists (select 1 from app.agent_person_only x where x.conv = split_part(p_item.source_ref, '@', 1)) $$;

select pg_temp.patch_fn('app.agent_op(text,text,jsonb)'::regprocedure, $o$  if p_op not in ('call', 'finish') then$o$, $n$  if p_op = 'site_call' then
    select * into e from app.agent_item where id::text = lower(coalesce(a ->> 'id', '')) and role = r.role and status = 'running';
    return jsonb_build_object('ok', true, 'call', case when e.id is null or r.preview_only then null else app._agent_site_call(e) end);
  end if;
  if p_op not in ('call', 'finish') then$n$);

revoke all on function app.site_words_error(text), app._agent_site_call(app.agent_item) from public, anon, authenticated;
grant execute on function app.site_words_error(text), app._agent_site_call(app.agent_item) to service_role;

-- Six ways a customer was missed or told something wrong, closed for good (kit 0.112.0, REQ-143). Apply after answer-order, with
-- pg_temp.patch_fn (patch-fn.sql.tmpl) in front. A site with refund asks applies refund-once.sql.tmpl too.
--   1. They wrote again: an answer goes out only when it covers their last message. The record is read once more at the moment of sending
--      (and rolled back); when their words changed since the agent read them, the answer is refused and the agent reads again. An item closed
--      without an answer ("they only said thanks") comes back when they write more.
--   2. Money of their own order: an amount said about "your total, balance, deposit, booking" is one of their order's own amounts, never one
--      from a price list or our facts. "Paid" and "you owe" need the order open in this run, and may not say the opposite of it.
--   3. Near the spend limit only the people who wait are served, and they all are: `next` takes {"waiting": true}.
-- Tests: src/sql/tests/62_six_misses.sql.

alter table app.agent_call add column theirs text, add column owes numeric[], add column paid numeric[];
alter table app.agent_call drop constraint if exists agent_call_state_check;
alter table app.agent_call add constraint agent_call_state_check check (state in ('refused', 'read', 'preview', 'done', 'old'));

-- Every word of the other side in a record, as one mark: lists of messages {sender | from | direction | who, body | message | text}. Null: no such list.
create function app._agent_theirs(v jsonb) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  with recursive w(path, node) as (
    select '{}'::text[], v
    union all
    select w.path || o.key, o.value from w cross join lateral (
      select x.key, x.value from jsonb_each(case when jsonb_typeof(w.node) = 'object' then w.node else '{}'::jsonb end) x
        where x.key !~* '^(notes?|staff_notes|history|audit|activity|log|calls|steps)$'
      union all select lpad(y.i::text, 6, '0'), y.value from jsonb_array_elements(case when jsonb_typeof(w.node) = 'array' then w.node else '[]'::jsonb end) with ordinality y(value, i)) o
     where cardinality(w.path) < 6),
  m as (select w.path, (select string_agg(lower(w.node ->> k), '|') from unnest(array['sender', 'sender_type', 'direction', 'from', 'who', 'author', 'side']) k where jsonb_typeof(w.node -> k) = 'string') as who, coalesce(w.node ->> 'body', w.node ->> 'message', w.node ->> 'text') as words
          from w where jsonb_typeof(w.node) = 'object'),
  k as (select m.*, who ~ '(^|\|)(in|inbound|customer|visitor|client|user|lead|guest|renter|lister|owner|seller|buyer|advertiser|distributor|supplier|cardholder|enquirer|brand|company|subcontractor)($|\|)' as theirs from m where who is not null and words is not null)
  select case when bool_or(theirs or who ~ '(^|\|)(staff|agent|ai|bot|system|out|outbound|us|we|admin|site|(the )?office|[^|]*assistant|[^|]*team)($|\|)')
    then count(*) filter (where theirs) || ':' || md5(coalesce(string_agg(words, E'\n' order by path) filter (where theirs), '')) end from k $$;

-- What a person still owes ('owes') or has paid ('paid'), as their order says it, in dollars; a plain yes or no counts as 1 or 0, and an order
-- that names a total and what was paid owes the difference. Null: this record is nobody's order (it has no paid or owed field).
create function app._agent_owes(v jsonb, p_what text) returns numeric[]
language sql immutable set search_path = pg_catalog, pg_temp as $$
  with l as (select x.key, regexp_replace(x.key, '_(cents|cad|usd)$', '') as k, case when lower(x.value) = 'true' then 1 when lower(x.value) = 'false' then 0
        else regexp_replace(x.value, '[^0-9.-]', '', 'g')::numeric / case when x.key ~ '_cents$' then 100 else 1 end end as n, lower(x.value) in ('true', 'false') as yes_no
      from app._agent_leaves(v) x where x.key ~ '(^|_)(total|balance|owed|owing|outstanding|unpaid|due|to_pay|paid|paid_out)(_(cents|cad|usd))?$' and x.key !~ '(wallet|reward|payout|refund|commission|cash|(^|_)ad_|company|their_)'
       and (lower(x.value) in ('true', 'false') or x.value ~* '^\s*-?(ca|us|c)?\$?\s?\d[\d,]{0,14}(\.\d{1,8})?(\s?(cad|usd))?\s*$')),
  q as (select coalesce(array_agg(n) filter (where k ~ '(^|_)(paid|paid_out)$'), '{}') as paid, coalesce(array_agg(n) filter (where k ~ '(^|_)(balance|owed|owing|outstanding|unpaid|due|to_pay)$' and not yes_no), '{}') as owes,
      count(*) filter (where k = 'total') as totals, max(n) filter (where k = 'total') as total, count(*) filter (where k = 'paid' and not yes_no) as paids, max(n) filter (where k = 'paid' and not yes_no) as paid1 from l)
  select case when cardinality(paid) + cardinality(owes) = 0 then null when p_what = 'paid' then paid
    when cardinality(owes) = 0 and totals = 1 and paids = 1 then array[total - paid1] else owes end from q $$;

-- Did they write again since the conversation was read? The same read once more, rolled back. Their words now, as a mark; null when nothing is new.
create function app._agent_wrote_again(p_item app.agent_item, p_target text default null) returns text
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare c app.agent_call; t app.agent_tool; v_staff uuid; v_now text;
begin
  if p_item.source is distinct from 'inbox' then return null; end if;
  select x.* into c from app.agent_call x where x.item_id = p_item.id and x.state in ('read', 'old') and x.theirs is not null and (p_target is null or p_target = any (x.opens)) order by x.id desc limit 1;
  select x.* into t from app.agent_tool x where x.role = p_item.role and x.tool = c.tool;
  select r.staff_id into v_staff from app.agent_role r where r.role = p_item.role;
  if c.id is null or t.tool is null or v_staff is null then return null; end if;
  begin
    perform set_config('app.agent_item', p_item.id::text, true); -- a site's own read asks which item runs
    v_now := app._agent_theirs(app._agent_clean(case when t.call like 'own\_%' then app._agent_own(v_staff, t.name, c.args) else app._agent_door(v_staff, t.call, t.name, c.args) end));
    raise exception 'looked' using errcode = 'AGPRE';
  exception when sqlstate 'AGPRE' then null; when others then return null; -- it cannot be read now: the other checks decide
  end;
  return case when v_now is distinct from c.theirs then v_now end;
end $$;

-- An item closed without an answer while they wrote more goes back to the queue. What was read before counts no more, and each new message opens
-- it once.
create function app._agent_reopen(p_item app.agent_item) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare v_now text;
begin
  if app._agent_wrote(p_item) or exists (select 1 from app.agent_person_only x where x.conv = split_part(p_item.source_ref, '@', 1)) then return false; end if;
  v_now := app._agent_wrote_again(p_item);
  if v_now is null then return false; end if;
  update app.agent_call set state = 'old', theirs = case when theirs is not null then v_now end where item_id = p_item.id and state in ('read', 'old');
  update app.agent_item set status = 'queued', claimed_at = null, finished_at = null, attempts = 0, outcome = null where id = p_item.id;
  return true;
end $$;

-- Words about the money of this person, against their own order. p_item null: the website's AI, which never has an order open.
create function app._agent_money_error(p_item uuid, p_body text) returns text
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare s text; m text[]; v_ok text[]; v_owes numeric[]; v_paid numeric[]; v_order boolean; v_clear boolean; v_neg boolean; v_not boolean; v_got boolean;
  k_no constant text := '\m(not|never|yet to be|isn''t|aren''t|hasn''t|haven''t|wasn''t|don''t)\M';
  k_own constant text := '(\m(your|this) (\w+ ){0,2}(total|balance|deposit|booking|order|invoice|payment|stay|rental|job|project|sale|price)\M|\m(the|a) (\w+ )?(total|balance|amount due|sum due|amount owing)\M|\m(total|balance|amount|deposit)( due)?\s*:|\myou(''ve| have|''ll| will| still| already| now| only| just)* (need to pay|have to pay|must pay|owe|paid|pay)\M|\mleft to pay\M)';
  k_clear constant text := '(\m(paid in full|fully paid|all paid|paid off|paid up(?! front\M)|settled in full|no balance|zero balance)\M|\m(balance|payment|invoice|bill|account|order|booking|deposit) (is|are|has been|have been|was) (now |already |all |fully )*(paid|settled)\M(?! (by|with|at|on|to|when|out|in|through|via|upon)\M)|\mnothing (is |more |else |further )*(left|due|owed|owing|to pay|outstanding|remaining)\M|\m(do not|don''t) owe\M|\mowe nothing\M)';
  k_owes constant text := '(\myou (still )?owe\M(?! nothing)|\mstill (due|owing|unpaid|outstanding|to pay|left to pay)\M|\m(is|remains) (unpaid|outstanding|owing)\M|\m(have not|haven''t|did not|didn''t) (yet )?(received?|got|get|see|seen) (your|the|any) (\w+ )?(payment|deposit|e-?transfer|money)\M|\m(payment|deposit|e-?transfer) (has not|hasn''t|did not|didn''t) (yet )?(arrived?|come|cleared?|gone)\M)';
  k_got constant text := '(\m(your|the) (\w+ )?(payment|deposit|e-?transfer)\M.{0,30}\m(received|arrived|went through|cleared|came in)\M|\m(we|i)( have|''ve)? (received|got) your (\w+ )?(payment|deposit|e-?transfer|money)\M|\myou(''ve| have)? (already |fully )?paid\M)';
begin
  select bool_or(c.owes is not null), array_agg(distinct f) into v_order, v_ok from app.agent_call c left join lateral unnest(c.figures) f on true where c.item_id = p_item and c.state = 'read' and c.owes is not null and c.tag is distinct from 'facts';
  select array_agg(o) into v_owes from app.agent_call c, unnest(c.owes) o where c.item_id = p_item and c.state = 'read' and c.tag is distinct from 'facts';
  select array_agg(o) into v_paid from app.agent_call c, unnest(c.paid) o where c.item_id = p_item and c.state = 'read' and c.tag is distinct from 'facts';
  for s in select x from regexp_split_to_table(regexp_replace(translate(lower(coalesce(p_body, '')), chr(8217), ''''), '\m(approx|incl|excl|no|est)\.', '\1', 'g'), '(?<=[.!?;])\s+|\n+') x where x !~ '\?\s*$' loop
    -- a rule ("the balance is due when you arrive") is no word about what they paid
    if s !~ '\m(if|when|once|after|until|before|unless|as soon as|usually|normally|always)\M' then
      -- "you have not paid" is a word about them; "we never ask to be paid up front" is a rule
      v_neg := s ~ (k_no || '( \w+){0,3} (paid|settled)\M');
      v_not := v_neg and s ~ '\m(you (have|haven''t|did|didn''t|still|are|aren''t)|(your|the) (\w+ )?(balance|payment|invoice|bill|account|order|booking|deposit|total) (is|isn''t|has|hasn''t|was|wasn''t))( \w+){0,4} (paid|settled)\M' and s !~ '\m(need|have) to\M';
      v_clear := not v_neg and s ~ k_clear; v_got := not v_neg and s !~ k_owes and s ~ k_got;
      if (v_not or v_clear or v_got or s ~ k_owes) and not coalesce(v_order, false) then
        return 'Open their order, booking or invoice in this run before you say what is paid or still owed. When you cannot open it, leave that sentence out.';
      end if;
      if v_clear and s !~ k_owes and (cardinality(v_owes) > 0 and (select min(o) from unnest(v_owes) o) > 0 or coalesce(cardinality(v_owes), 0) = 0 and
          (select case when s ~ '\mdeposit\M' and s !~ '\m(full|fully|nothing|no balance|balance)\M' then max(o) else min(o) end from unnest(v_paid) o) <= 0) then
        return 'Their record shows money still to pay. Copy what it says, or leave that sentence out.';
      end if;
      if (v_not or s ~ k_owes) and cardinality(v_owes) > 0 and (select max(o) from unnest(v_owes) o) <= 0 then return 'Their record shows nothing left to pay. Copy what it says, or leave that sentence out.'; end if;
      if v_got and cardinality(v_paid) > 0 and (select max(o) from unnest(v_paid) o) <= 0 then return 'Their record shows no payment from them yet. Copy what it says, or leave that sentence out.'; end if;
    end if;
    if coalesce(v_order, false) and s ~ k_own and s !~ '\m(if|unless|would|could|instead|extra|per|each|new|another|second|additional)\M' then
      for m in select regexp_matches(s, '((?:us|ca|c)?[$€£]\s?)?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(\s?(?:[$€£]|dollars?\M|bucks?\M|cad\M|usd\M|usdt\M|usdc\M))?', 'g') loop
        continue when m[1] is null and m[3] is null or length(m[2]) > 30;
        if not 'm:' || trim_scale(replace(m[2], ',', '')::numeric) = any (coalesce(v_ok, '{}')) then
          return format('%s is not an amount of their own order. What is agreed counts: copy the amount from their order, not from a price list or our facts.', m[2]);
        end if;
      end loop;
    end if;
  end loop;
  return null;
end $$;

select pg_temp.patch_fn('app._agent_text_error(uuid,text)'::regprocedure, $o$  return coalesce(app._agent_figure_error(p_item, t), $o$, $n$  return coalesce(app._agent_figure_error(p_item, t), app._agent_money_error(p_item, t), $n$);

select pg_temp.patch_fn('app._agent_call(app.agent_role,app.agent_item,text,jsonb,boolean)'::regprocedure, $o$  if v_err is null then
    perform set_config('app.agent_item', e.id::text, true);$o$, $n$  if v_err is null and v_write and coalesce(p_confirm, false) and t.body_key is not null and app._agent_wrote_again(e, v_target) is not null then
    v_err := 'They wrote again after you read this. Open the conversation again, then answer everything they wrote in one message.';
  end if;
  if v_err is null then
    perform set_config('app.agent_item', e.id::text, true);$n$);
select pg_temp.patch_fn('app._agent_call(app.agent_role,app.agent_item,text,jsonb,boolean)'::regprocedure, 'insert into app.agent_call (sent, ', 'insert into app.agent_call (theirs, owes, paid, sent, ');
select pg_temp.patch_fn('app._agent_call(app.agent_role,app.agent_item,text,jsonb,boolean)'::regprocedure, 'values (v_state = ''done'' and app._agent_outbound() > v_out,',
  'values (case when v_state = ''read'' then app._agent_theirs(v) end, case when v_state = ''read'' then app._agent_owes(v, ''owes'') end, case when v_state = ''read'' then app._agent_owes(v, ''paid'') end, v_state = ''done'' and app._agent_outbound() > v_out,');

-- closed without an answer while they wrote more: the item goes back to the queue
select pg_temp.patch_fn('app._agent_finished(app.agent_item,text)'::regprocedure, $o$begin
$o$, $n$begin
  if e.status = 'done' and app._agent_reopen(e) then
    select * into e from app.agent_item where id = e.id;
    return e;
  end if;
$n$);
select pg_temp.patch_fn('app._agent_sweep(timestamp with time zone)'::regprocedure, $o$  for r in select * from app.agent_role where enabled and staff_id is not null order by role loop
$o$, $n$  for r in select * from app.agent_role where enabled and staff_id is not null order by role loop
    -- an item closed without an answer keeps its name while the same first message waits: more words from them open it again
    for w in select i as item from app._agent_work(r.role) x join app.agent_item i on i.role = r.role and i.source = 'inbox' and i.source_ref = left(x.ref, 200)
              where x.source = 'inbox' and i.status = 'done' and i.finished_at > p_now - interval '7 days' limit 50 loop
      perform app._agent_reopen(w.item);
    end loop;
$n$);

-- the people who wait, all of them, when the budget is nearly used
select pg_temp.patch_fn('app.agent_op(text,text,jsonb)'::regprocedure, $o$status = 'queued' and priority <= v_max order by$o$, $n$status = 'queued'
      and (source = 'inbox' or priority <= v_max and a -> 'waiting' is distinct from 'true'::jsonb) order by$n$);

revoke all on function app._agent_theirs(jsonb), app._agent_owes(jsonb, text), app._agent_wrote_again(app.agent_item, text), app._agent_reopen(app.agent_item), app._agent_money_error(uuid, text) from public, anon, authenticated;
grant execute on function app._agent_theirs(jsonb), app._agent_owes(jsonb, text), app._agent_wrote_again(app.agent_item, text), app._agent_reopen(app.agent_item), app._agent_money_error(uuid, text) to service_role;

-- The same refund is asked for once (kit 0.112.0, REQ-143). For a site with app.refund_ask. A person who asks for the same amount on the same
-- payment, order or stay while the first one waits or is on its way, or within ten minutes of it, is told so. A refund that rules made
-- (nobody asked for it by hand) is left alone. Test: src/sql/tests/62_six_misses.sql.
create function app._refund_once() returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  -- where a refund ends as done, an approved one is still on its way; elsewhere approved is the end
  v_done boolean := exists (select 1 from pg_constraint c where c.conrelid = 'app.refund_ask'::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) ~ '''done''');
  o jsonb; n jsonb := to_jsonb(new); v_money text := '$' || to_char(new.amount_cents / 100.0, 'FM999999990.00');
begin
  if new.asked_by is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('app.refund_once'));
  select to_jsonb(r) into o from app.refund_ask r
   where r.amount_cents = new.amount_cents and r.id <> new.id
     and to_jsonb(r) - '{id,amount_cents,asked_by,status}'::text[] @> (select jsonb_object_agg(k, n -> k) from unnest(array['payment_id', 'booking_id', 'request_id', 'job_id', 'project_id', 'sale_order_id']) k where n ? k)
     and (r.status in ('waiting', 'sending') or r.status = 'approved' and v_done or r.status in ('done', 'approved') and coalesce(r.decided_at, r.created_at) > now() - interval '10 minutes')
   order by r.created_at desc limit 1;
  if o is null then return new; end if;
  raise exception '%', case when o ->> 'status' = 'waiting' then format('A refund of %s on this is already asked for and waits for a decision. Decide on that one first.', v_money)
    when o ->> 'status' = 'sending' or o ->> 'status' = 'approved' and v_done then format('A refund of %s on this is already approved and on its way. Finish that one first.', v_money)
    else format('A refund of %s on this went out a moment ago. To send the same amount again, wait ten minutes.', v_money) end using errcode = 'P0001';
end $$;
create trigger refund_ask_once before insert on app.refund_ask for each row execute function app._refund_once();
revoke all on function app._refund_once() from public, anon, authenticated;
grant execute on function app._refund_once() to service_role;

-- a message or lead nobody answered is found for 60 days, not 14: one from before the agents were switched on was never taken (a chat stays at 14)
select pg_temp.patch_fn('app._agent_inbox(text,timestamptz)'::regprocedure, $o$m.at > p_now - interval '14 days'$o$, $n$m.at > p_now - interval '60 days'$n$);
select pg_temp.patch_fn('app._agent_inbox(text,timestamptz)'::regprocedure, $o$d.created_at > p_now - interval '14 days'$o$, $n$d.created_at > p_now - interval '60 days'$n$);

update app.schema_marker set version = 249, applied_at = now();
