-- The rental set (owner port list 2026-11-20). Charges by category, each with its evidence and a dispute kit for both
-- sides; deposits on a debit or prepaid card doubled; deposit holds kept for 30 days after the return where charges
-- can arrive late; rental extensions; search that reads "iPhone 15 Pro" and "iPhone15pro" as the same thing; a device
-- checklist for electronics; a tracker field on a listing.
--
-- A charge is a claim with a type. Types are data (app.charge_type): damage, missing, late, not returned or stolen,
-- returned the wrong way, cleaning for every category; smoking only where an item is enclosed; speeding, tires and
-- roadside only for vehicles. A category can set its own amount or switch a type off (app.category_charge). Every
-- charge carries evidence (app.claim_evidence): the pickup and return check photos and the rental's timeline are
-- added automatically; what cannot be automatic (a ticket, an invoice) is uploaded by the lister or becomes a task
-- for Trust and Safety, and a charge cannot be approved while required evidence is missing. An approved amount comes
-- from the deposit hold first and the rest from the card on file. All of it goes to the lister.
-- New build: no source row covers it, see docs/changes.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('deposit_hold_days', '30', 'Deposits: days after the return a hold is kept where charges can arrive late (vehicles, boats)', 'rentals', true),
  ('deposit_debit_percent', '200', 'Deposits: percent of the deposit held on a debit or prepaid card (200 is double)', 'rentals', true),
  ('claim_answer_days', '3', 'Charges: days the renter has to answer before Trust and Safety decide', 'rentals', true),
  ('extensions_on', 'true', 'Extensions: renters may ask to keep an item longer', 'rentals', true),
  ('extension_answer_hours', '12', 'Extensions: hours a lister has to answer before the ask lapses', 'rentals', true);

-- ------------------------------------------------------------------ what a category is like
alter table app.category add column traits text[] not null default '{}' check (traits <@ array['vehicle', 'enclosed', 'device', 'late_charges']);
update app.category set traits = array['vehicle', 'enclosed', 'late_charges'] where id = 'vehicles-trailers';
update app.category set traits = array['enclosed', 'late_charges'] where id = 'boats-watercraft';
update app.category set traits = array['enclosed'] where id = 'outdoor-camping';
update app.category set traits = array['device'] where id = 'cameras-electronics';
create function app.category_has(p_listing uuid, p_trait text) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce((select p_trait = any (c.traits) from app.listing l join app.category c on c.id = l.category_id where l.id = p_listing), false) $$;

-- a tracker on the item itself (alerts and tracker evidence only where this is set)
alter table app.listing add column tracker_ref text check (length(tracker_ref) between 3 and 80);

-- ------------------------------------------------------------------ charge types, by category
create table app.charge_type (
  code          text primary key check (code ~ '^[a-z][a-z_]{2,29}$'),
  label         text not null check (length(label) between 3 and 60),
  help          text not null check (length(help) between 10 and 300),
  needs_trait   text check (needs_trait in ('vehicle', 'enclosed', 'device', 'late_charges')),
  default_cents integer check (default_cents > 0),
  per_day       boolean not null default false,
  late_ok       boolean not null default false,
  evidence      text[] not null check (evidence <@ array['pickup_photo', 'return_photo', 'timeline', 'document', 'upload'] and cardinality(evidence) >= 1),
  sort          integer not null,
  active        boolean not null default true
);
insert into app.charge_type (code, label, help, needs_trait, default_cents, per_day, late_ok, evidence, sort) values
  ('damage', 'Damage', 'The item came back with new damage. The pickup and return photos show the difference.', null, null, false, false, array['pickup_photo', 'return_photo'], 10),
  ('missing', 'Missing part or item', 'A part or accessory that went out did not come back.', null, null, false, false, array['pickup_photo', 'return_photo'], 20),
  ('late', 'Late return', 'The item came back after the agreed time. Charged for each late day.', null, null, true, false, array['timeline'], 30),
  ('non_return', 'Not returned or stolen', 'The item was not returned. The amount is its replacement value.', null, null, false, true, array['timeline', 'document'], 40),
  ('improper_return', 'Returned the wrong way', 'Returned to the wrong place, not packed, not charged or left unattended.', null, 2500, false, false, array['return_photo'], 50),
  ('cleaning', 'Cleaning', 'The item came back dirty beyond normal use.', null, 5000, false, false, array['return_photo'], 60),
  ('smoking', 'Smoking', 'Smoke or vape smell or ash in an item where smoking is not allowed.', 'enclosed', 25000, false, false, array['return_photo'], 70),
  ('speeding', 'Speeding or traffic ticket', 'A ticket or toll from the rental days, with the notice attached.', 'vehicle', null, false, true, array['timeline', 'document'], 80),
  ('tires', 'Tire damage', 'A tire or wheel came back damaged or flat.', 'vehicle', null, false, false, array['pickup_photo', 'return_photo'], 90),
  ('roadside', 'Roadside help', 'A tow, lockout or jump start the renter caused, with the invoice attached.', 'vehicle', null, false, true, array['timeline', 'document'], 100),
  ('other', 'Something else', 'Anything the other types do not cover. Add a photo or a document.', null, null, false, false, array['upload'], 900);

create table app.category_charge (
  category_id text not null references app.category (id) on delete cascade,
  code        text not null references app.charge_type (code) on delete cascade,
  cents       integer check (cents > 0),
  active      boolean not null default true,
  primary key (category_id, code)
);
create index category_charge_code on app.category_charge (code);

-- the types a listing's category can be charged, with the amount that applies (the category's own, else the default)
create function app.charge_types_for(p_listing uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('code', t.code, 'label', t.label, 'help', t.help, 'cents', coalesce(cc.cents, t.default_cents), 'per_day', t.per_day, 'late_ok', t.late_ok, 'evidence', to_jsonb(t.evidence)) order by t.sort), '[]'::jsonb)
  from app.listing l join app.category c on c.id = l.category_id join app.charge_type t on t.active and (t.needs_trait is null or t.needs_trait = any (c.traits))
  left join app.category_charge cc on cc.category_id = c.id and cc.code = t.code
  where l.id = p_listing and coalesce(cc.active, true) $$;

-- ------------------------------------------------------------------ a claim is a typed charge with a number
create sequence app.claim_number start 1001;
alter table app.claim drop constraint claim_kind_check;
alter table app.claim add constraint claim_kind_fkey foreign key (kind) references app.charge_type (code);
alter table app.claim add column number text unique default ('AJX-' || nextval('app.claim_number')),
  add column collected_cents integer not null default 0 check (collected_cents >= 0),
  add column extra_payment_id uuid references app.payment (id) on delete set null,
  add column extra_error text check (length(extra_error) <= 300),
  add column answer_by timestamptz;
update app.claim set number = 'AJX-' || nextval('app.claim_number') where number is null;
alter table app.claim alter column number set not null;
update app.claim set collected_cents = approved_cents where status = 'charged';
create index claim_kind on app.claim (kind);
create index claim_extra_payment on app.claim (extra_payment_id);

create table app.claim_evidence (
  id           uuid primary key default gen_random_uuid(),
  claim_id     uuid not null references app.claim (id) on delete cascade,
  kind         text not null check (kind in ('pickup_photo', 'return_photo', 'timeline', 'document', 'upload', 'note')),
  source       text not null check (source in ('auto', 'lister', 'renter', 'staff')),
  by_id        uuid,
  label        text not null check (length(label) between 2 and 200),
  detail       jsonb not null default '{}',
  storage_key  text check (length(storage_key) between 5 and 200),
  content_type text check (content_type in ('image/jpeg', 'image/png', 'application/pdf')),
  bytes        integer check (bytes > 0),
  created_at   timestamptz not null default now(),
  check ((kind in ('timeline', 'note')) = (storage_key is null))
);
create index claim_evidence_claim on app.claim_evidence (claim_id, created_at);
create index claim_evidence_key on app.claim_evidence (storage_key) where storage_key is not null;
-- evidence is added, never changed or removed while the claim stands
create function app.claim_evidence_frozen() returns trigger language plpgsql as $$
begin raise exception 'Evidence cannot be changed. Add a new item instead.' using errcode = 'P0001'; end $$;
create trigger claim_evidence_frozen before update on app.claim_evidence for each row execute function app.claim_evidence_frozen();

-- what can be gathered by itself: the rental's timeline and every photo of the pickup and return checks (both sides)
create function app.claim_evidence_collect(p_claim uuid) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; n integer := 0; m integer;
begin
  select * into c from app.claim where id = p_claim; select * into q from app.rent_request where id = c.request_id;
  if not exists (select 1 from app.claim_evidence where claim_id = c.id and kind = 'timeline' and source = 'auto') then
    insert into app.claim_evidence (claim_id, kind, source, label, detail) values (c.id, 'timeline', 'auto', 'Rental timeline from Ajar''s records',
      jsonb_build_object('number', q.number, 'first_day', q.start_date, 'last_day', q.end_date, 'due_back', coalesce(q.end_at, (q.end_date + 1)::timestamp at time zone 'America/Toronto'),
        'booked_at', q.created_at, 'paid_at', q.paid_at, 'terms_signed_at', q.signed_at, 'picked_up_at', q.picked_up_at, 'returned_at', q.returned_at,
        'late_days', greatest(0, (coalesce(q.returned_at, now()) at time zone 'America/Toronto')::date - q.end_date), 'deposit_cents', q.deposit_cents, 'currency', q.currency,
        'checks_done', (select coalesce(jsonb_agg(jsonb_build_object('stage', h.stage, 'by', h.by_role, 'at', h.completed_at) order by h.completed_at), '[]'::jsonb) from app.handover h where h.request_id = q.id and h.completed_at is not null)));
    n := n + 1;
  end if;
  insert into app.claim_evidence (claim_id, kind, source, label, detail, storage_key, content_type, bytes)
    select c.id, h.stage || '_photo', 'auto', initcap(h.stage) || ' check photo by the ' || h.by_role || ': ' || left(coalesce(h.items -> ph.item ->> 'label', 'item ' || (ph.item + 1)), 120),
      jsonb_build_object('taken_at', ph.created_at, 'check_done_at', h.completed_at, 'by', h.by_role, 'item', ph.item), ph.storage_key, ph.content_type, ph.bytes
    from app.handover h join app.handover_photo ph on ph.handover_id = h.id
    where h.request_id = q.id and ph.content_type in ('image/jpeg', 'image/png') and not exists (select 1 from app.claim_evidence e where e.claim_id = c.id and e.storage_key = ph.storage_key)
    order by h.stage, ph.created_at;
  get diagnostics m = row_count;
  return n + m;
end $$;

-- the required kinds a claim still lacks. A photo or document the lister or staff add counts for "upload"; staff may
-- also stand in for a missing kind with an item of that kind (for example return photos taken at the counter).
create function app.claim_evidence_missing(p_claim uuid) returns text[] language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(array_agg(k order by k), '{}') from app.claim c join app.charge_type t on t.code = c.kind, unnest(t.evidence) k
  where c.id = p_claim and not exists (select 1 from app.claim_evidence e where e.claim_id = c.id
    and (e.kind = k or (k = 'upload' and e.kind in ('document', 'pickup_photo', 'return_photo') and e.source <> 'auto') or (k = 'document' and e.kind = 'upload' and e.content_type = 'application/pdf'))) $$;

create function app.claim_evidence_json(p_claim uuid) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'source', e.source, 'label', e.label, 'detail', e.detail, 'key', e.storage_key, 'content_type', e.content_type, 'bytes', e.bytes, 'at', e.created_at)
    order by case e.kind when 'timeline' then 0 when 'pickup_photo' then 1 when 'return_photo' then 2 else 3 end, e.created_at), '[]'::jsonb) from app.claim_evidence e where e.claim_id = p_claim $$;

-- when can the lister open a charge: while the item is out, within the return window, and for types that can arrive
-- late (tickets, roadside, an item never returned) for deposit_hold_days after the return
create function app.claim_window(q app.rent_request, p_late_ok boolean) returns boolean language sql stable security definer set search_path = app, pg_temp as $$
  select q.status = 'active' or (q.status = 'returned' and q.returned_at > now() - make_interval(hours => coalesce(app.setting_int('return_window_hours'), 48)))
    or (p_late_ok and q.status in ('returned', 'closed') and q.returned_at > now() - make_interval(days => coalesce(app.setting_int('deposit_hold_days'), 30))) $$;

create or replace function app.api_claim_open(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; c app.claim; l app.listing; r app.account; v_amount integer; t jsonb; v_kind text := coalesce(nullif(p ->> 'kind', ''), 'damage'); v_missing text[];
begin
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and lister_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  select e into t from jsonb_array_elements(app.charge_types_for(q.listing_id)) e where e ->> 'code' = v_kind;
  if t is null then raise exception 'That kind of charge does not apply to this item. Choose one from the list.' using errcode = 'P0001'; end if;
  if not app.claim_window(q, (t ->> 'late_ok')::boolean) then
    raise exception 'This charge can be opened while the item is out or within % hours of the return.', coalesce(app.setting_int('return_window_hours'), 48) using errcode = 'P0001'; end if;
  if exists (select 1 from app.claim x where x.request_id = q.id and x.kind = v_kind and x.status in ('open', 'approved')) then raise exception 'A charge of this kind is already open on this rental.' using errcode = 'P0001'; end if;
  begin v_amount := round((p ->> 'amount')::numeric * 100)::integer; exception when others then v_amount := null; end;
  if v_amount is null or v_amount <= 0 then raise exception 'Write the amount you ask for.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p ->> 'description', ''))) < 20 then raise exception 'Describe what happened in a few sentences (at least 20 characters).' using errcode = 'P0001'; end if;
  insert into app.claim (request_id, kind, amount_cents, description, answer_by) values (q.id, v_kind, v_amount, left(app.mask_contact(btrim(p ->> 'description')), 2000), now() + make_interval(days => coalesce(app.setting_int('claim_answer_days'), 3))) returning * into c;
  perform app.claim_evidence_collect(c.id);
  v_missing := app.claim_evidence_missing(c.id);
  insert into app.todo (title, priority, source, kind, role, url, subject) values ('Charge ' || c.number || ' on ' || q.number || ' (' || (t ->> 'label') || '): review the evidence and decide', 1, 'claim', 'claim', 'trust_safety', '/staff/claims/' || c.id, 'claim:' || c.id);
  if cardinality(v_missing) > 0 then
    insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('Charge ' || c.number || ' needs evidence before it can be approved', 1, 'claim', 'claim_evidence', 'trust_safety', '/staff/claims/' || c.id, 'claim-evidence:' || c.id, 'Missing: ' || array_to_string(v_missing, ', '))
      on conflict (subject) where done_at is null do nothing;
  end if;
  select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id;
  perform app.act('request', 'A charge was opened on ' || q.number, '/staff/claims/' || c.id, 'claim', 'claim', c.id::text);
  return jsonb_build_object('id', c.id, 'number', c.number, 'missing', to_jsonb(v_missing), 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_damage_found', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'kind', c.kind, 'kind_label', t ->> 'label', 'claim_number', c.number,
      'amount_cents', c.amount_cents, 'currency', q.currency, 'answer_by', c.answer_by)),
    jsonb_build_object('code', 'staff_claim_opened', 'to', app.staff_emails('admin', 'trust_safety'), 'data', jsonb_build_object('title', l.title, 'number', q.number, 'claim_id', c.id, 'kind', c.kind, 'kind_label', t ->> 'label', 'claim_number', c.number, 'amount_cents', c.amount_cents, 'currency', q.currency,
      'missing', to_jsonb(v_missing)))));
end $$;

-- evidence added by a person: the lister or the renter of the rental (while the charge is open), or staff
create function app.claim_evidence_put(p_claim uuid, p_source text, p_by uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; v_kind text := coalesce(nullif(p ->> 'kind', ''), 'upload'); v_label text := btrim(left(app.mask_contact(coalesce(p ->> 'label', '')), 200)); e app.claim_evidence;
begin
  select * into c from app.claim where id = p_claim for update;
  if c.id is null or c.status not in ('open', 'approved') then raise exception 'Evidence can be added while the charge is open.' using errcode = 'P0001'; end if;
  if p_source <> 'staff' and v_kind not in ('upload', 'document', 'note') then v_kind := 'upload'; end if;
  if (select count(*) from app.claim_evidence where claim_id = c.id and source = p_source) >= 40 then raise exception 'That is the most evidence one side can add to a charge.' using errcode = 'P0001'; end if;
  if v_kind = 'note' then
    if length(v_label) < 10 then raise exception 'Write the note in a sentence or two (at least 10 characters).' using errcode = 'P0001'; end if;
    insert into app.claim_evidence (claim_id, kind, source, by_id, label) values (c.id, 'note', p_source, p_by, v_label) returning * into e;
  else
    if coalesce(p ->> 'key', '') !~ '^evidence/[0-9a-f]{32}/[0-9a-f]{32}\.(jpg|png|pdf)$' then raise exception 'The file did not arrive. Try again.' using errcode = 'P0001'; end if;
    if p ->> 'content_type' = 'application/pdf' and v_kind = 'upload' then v_kind := 'document'; end if;
    insert into app.claim_evidence (claim_id, kind, source, by_id, label, storage_key, content_type, bytes)
      values (c.id, v_kind, p_source, p_by, case when length(v_label) >= 2 then v_label else initcap(p_source) || ' upload' end, p ->> 'key', p ->> 'content_type', (p ->> 'bytes')::integer) returning * into e;
  end if;
  if cardinality(app.claim_evidence_missing(c.id)) = 0 then update app.todo set done_at = now() where subject = 'claim-evidence:' || c.id and done_at is null; end if;
  return jsonb_build_object('id', e.id, 'kind', e.kind, 'missing', to_jsonb(app.claim_evidence_missing(c.id)));
end $$;
create function app.api_claim_evidence_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_role text;
begin
  select app.handover_role(c.request_id, app.uuid_of(p, 'account_id')) into v_role from app.claim c where c.id = app.uuid_of(p, 'claim_id');
  if v_role is null then raise exception 'That charge was not found.' using errcode = 'P0001'; end if;
  return app.claim_evidence_put(app.uuid_of(p, 'claim_id'), v_role, app.uuid_of(p, 'account_id'), p);
end $$;
create function app.d_claim_evidence_add(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare r jsonb;
begin
  perform app.need_role('admin', 'trust_safety');
  r := app.claim_evidence_put(app.uuid_of(p, 'id'), 'staff', app.me(), p);
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'claim.evidence', p ->> 'id', jsonb_build_object('kind', r ->> 'kind', 'evidence_id', r ->> 'id'));
  return r || jsonb_build_object('ok', true);
end $$;

-- the claim as both sides and staff read it: now with its number, type, evidence and what is still missing
create or replace function app.claim_json(c app.claim) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select to_jsonb(c) - 'decided_by' || jsonb_build_object('handovers', (select coalesce(jsonb_agg(app.handover_json(h) order by h.stage desc, h.by_role), '[]'::jsonb) from app.handover h where h.request_id = c.request_id and h.completed_at is not null),
    'kind_label', (select label from app.charge_type where code = c.kind), 'evidence', app.claim_evidence_json(c.id), 'missing', to_jsonb(app.claim_evidence_missing(c.id))) $$;

create or replace function app.api_claim_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('role', app.handover_role(q.id, app.uuid_of(p, 'account_id')), 'number', q.number, 'status', q.status, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'price_day_cents', q.price_day_cents,
    'can_open', app.handover_role(q.id, app.uuid_of(p, 'account_id')) = 'lister' and app.claim_window(q, app.category_has(q.listing_id, 'late_charges')),
    'late_window', q.status = 'closed' or (q.status = 'returned' and q.returned_at <= now() - make_interval(hours => coalesce(app.setting_int('return_window_hours'), 48))),
    'late_days', case when q.status in ('active', 'returned') then greatest(0, coalesce(q.returned_at, now())::date - q.end_date) else 0 end, 'late_fee_percent', app.setting_int('late_fee_percent'),
    'types', app.charge_types_for(q.listing_id), 'answer_days', app.setting_int('claim_answer_days'),
    'claims', (select coalesce(jsonb_agg(app.claim_json(c) order by c.created_at desc), '[]'::jsonb) from app.claim c where c.request_id = q.id))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') and app.handover_role(q.id, app.uuid_of(p, 'account_id')) is not null $$;

-- a decision needs the evidence; the amount is no longer capped by the deposit (the rest comes from the card on file)
select pg_temp.patch_fn('app.d_claim_decide(jsonb)'::regprocedure, $o$    if v_amount > coalesce(q.deposit_cents, 0) then raise exception 'The most that can come from the deposit hold is %.', to_char(coalesce(q.deposit_cents, 0) / 100.0, 'FM999990.00') using errcode = 'P0001'; end if;$o$,
  $n$    if cardinality(app.claim_evidence_missing(c.id)) > 0 then raise exception 'This charge cannot be approved yet. Evidence is missing: %. Add it, or ask the lister for it.', array_to_string(app.claim_evidence_missing(c.id), ', ') using errcode = 'P0001'; end if;$n$);
select pg_temp.patch_fn('app.d_claim_decide(jsonb)'::regprocedure, $o$'Capture the approved claim on ' || q.number || ' from the deposit hold'$o$, $n$'Collect approved charge ' || c.number || ' on ' || q.number || ' (deposit hold first, then the card on file)'$n$);
select pg_temp.patch_fn('app.d_claim_decide(jsonb)'::regprocedure, $o$  update app.todo set done_at = now() where subject = 'claim:' || c.id and done_at is null;$o$, $n$  update app.todo set done_at = now() where subject in ('claim:' || c.id, 'claim-evidence:' || c.id) and done_at is null;$n$);
-- a declined charge tells the renter with the reason; an approved one tells the renter before the money moves
select pg_temp.patch_fn('app.d_claim_decide(jsonb)'::regprocedure, $o$jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id))) else '[]'::jsonb end);$o$,
  $n$jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'claim_number', c.number, 'reason', c.decision_note)))
      else jsonb_build_array(jsonb_build_object('code', 'renter_charge_approved', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'claim_number', c.number,
        'kind_label', (select label from app.charge_type where code = c.kind), 'amount_cents', c.approved_cents, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'reason', c.decision_note))) end);$n$);

-- collecting: the deposit hold first, the rest from the card on file under the charge's own number (AJX-)
create or replace function app.d_claim_capture(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; y app.payment; k app.payment_customer; v_hold integer := 0; v_extra integer;
begin
  perform app.need_role('admin', 'finance');
  select * into c from app.claim where id = app.uuid_of(p, 'id') and status = 'approved' for update;
  if c.id is null then raise exception 'Only an approved charge can be collected.' using errcode = 'P0001'; end if;
  if not app.role_in('admin') and c.approved_cents > app.setting_int('claim_finance_limit_cents') then raise exception 'This charge is above the Finance limit: an Admin collects it.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = c.request_id; select * into y from app.payment where id = q.deposit_payment_id and status = 'authorized';
  select * into k from app.payment_customer where party_id = q.renter_id;
  if y.id is not null then v_hold := least(c.approved_cents, y.amount_cents)::integer; end if;
  v_extra := c.approved_cents - v_hold;
  if v_extra > 0 and k.method_id is null then
    if v_hold = 0 then raise exception 'There is no deposit hold and no card on file. Ask the renter to pay from their rental page.' using errcode = 'P0001'; end if;
    v_extra := 0;  -- collect what the hold covers; the rest becomes a task
  end if;
  return jsonb_build_object('claim_id', c.id, 'number', c.number, 'intent_id', case when v_hold > 0 then y.intent_id end, 'amount_cents', v_hold, 'extra_cents', v_extra, 'party_id', q.renter_id,
    'customer_id', k.customer_id, 'method_id', k.method_id, 'currency', lower(q.currency));
end $$;

create or replace function app.api_claim_captured(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.claim; q app.rent_request; l app.listing; r app.account; v_hold integer := greatest(coalesce((p ->> 'hold_cents')::integer, 0), 0); v_extra integer := 0; y app.payment; v_got integer; v_paid_out boolean;
begin
  select * into c from app.claim where id = app.uuid_of(p, 'claim_id') and status = 'approved' for update;
  if c.id is null then return jsonb_build_object('notices', '[]'::jsonb); end if;
  if p ? 'hold_cents' is not true then v_hold := c.approved_cents; end if;  -- the older call: all of it came from the hold
  select * into y from app.payment where id = app.uuid_of(p, 'extra_payment_id') and status = 'succeeded' and reference = c.number;
  if y.id is not null then v_extra := y.captured_cents::integer; end if;
  v_got := least(v_hold + v_extra, c.approved_cents);
  if v_got <= 0 then
    update app.claim set extra_error = left(coalesce(p ->> 'extra_error', 'Nothing could be collected.'), 300) where id = c.id;
    return jsonb_build_object('notices', '[]'::jsonb, 'collected_cents', 0);
  end if;
  update app.claim set status = 'charged', charged_at = now(), collected_cents = v_got, extra_payment_id = y.id, extra_error = nullif(left(coalesce(p ->> 'extra_error', ''), 300), '') where id = c.id returning * into c;
  select payout_id is not null into v_paid_out from app.rent_request where id = c.request_id;
  update app.rent_request set status = case when status = 'returned' then 'closed' else status end, closed_at = case when status = 'returned' then now() else closed_at end,
      lister_earnings_cents = coalesce(lister_earnings_cents, 0) + v_got, deposit_released_at = case when v_hold > 0 then now() else deposit_released_at end where id = c.request_id returning * into q;
  update app.todo set done_at = now() where subject = 'claim-capture:' || c.id and done_at is null;
  if v_got < c.approved_cents then
    insert into app.todo (title, priority, source, kind, role, url, subject, detail) values ('Charge ' || c.number || ': ' || to_char((c.approved_cents - v_got) / 100.0, 'FM999990.00') || ' could not be collected. Send the renter a pay link', 1, 'claim', 'claim_balance', 'finance', '/staff/claims/' || c.id, 'claim-balance:' || c.id, c.extra_error)
      on conflict (subject) where done_at is null do nothing;
  end if;
  if v_paid_out then
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Charge ' || c.number || ' was collected after the rental was paid out: pay the lister ' || to_char(v_got / 100.0, 'FM999990.00'), 1, 'claim', 'claim_payout', 'finance', '/staff/claims/' || c.id, 'claim-payout:' || c.id)
      on conflict (subject) where done_at is null do nothing;
  end if;
  insert into app.audit_log (actor, action, subject, detail) values ('system', 'claim.collected', c.id::text, jsonb_build_object('hold_cents', v_hold, 'card_cents', v_extra, 'approved_cents', c.approved_cents));
  select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id;
  return jsonb_build_object('collected_cents', v_got, 'notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_extra_charge', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'claim_number', c.number,
      'kind_label', (select label from app.charge_type where code = c.kind), 'amount_cents', v_got, 'hold_cents', v_hold, 'card_cents', v_extra, 'deposit_cents', q.deposit_cents, 'currency', q.currency, 'reason', c.decision_note)),
    jsonb_build_object('code', 'lister_charge_collected', 'to', jsonb_build_array((select email from app.account where id = q.lister_id)), 'data', jsonb_build_object('first', app.first_name((select name from app.account where id = q.lister_id)), 'title', l.title,
      'number', q.number, 'id', q.id, 'claim_number', c.number, 'amount_cents', v_got, 'approved_cents', c.approved_cents, 'currency', q.currency))));
end $$;

-- ------------------------------------------------------------------ the dispute kit: one record both sides and staff can download
-- Everything about one charge in one place: the rental, the type and amount, both statements, the decision, the
-- timeline and the list of evidence. Contact details stay masked; the staff copy adds the payment facts a card
-- dispute asks for.
create function app.claim_kit(p_claim uuid, p_staff boolean) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('claim', jsonb_build_object('number', c.number, 'kind', c.kind, 'kind_label', t.label, 'status', c.status, 'amount_cents', c.amount_cents, 'approved_cents', c.approved_cents, 'collected_cents', c.collected_cents,
      'opened_at', c.created_at, 'answer_by', c.answer_by, 'decided_at', c.decided_at, 'charged_at', c.charged_at, 'lister_statement', c.description, 'renter_statement', c.renter_note, 'decision', c.decision_note),
    'rental', jsonb_build_object('number', q.number, 'title', l.title, 'category', (select name from app.category where id = l.category_id), 'first_day', q.start_date, 'last_day', q.end_date, 'units', q.units, 'total_cents', q.total_cents,
      'deposit_cents', q.deposit_cents, 'currency', q.currency, 'picked_up_at', q.picked_up_at, 'returned_at', q.returned_at, 'terms_signed_at', q.signed_at),
    'lister', app.first_name(o.name), 'renter', app.first_name(r.name), 'evidence', app.claim_evidence_json(c.id), 'missing', to_jsonb(app.claim_evidence_missing(c.id)),
    'checks', (select coalesce(jsonb_agg(app.handover_json(h) order by h.stage desc, h.by_role), '[]'::jsonb) from app.handover h where h.request_id = q.id and h.completed_at is not null),
    'made_at', now())
    || case when p_staff then jsonb_build_object('staff', jsonb_build_object('renter_name', r.name, 'renter_email', r.email, 'lister_name', o.name, 'lister_email', o.email,
        'payments', (select coalesce(jsonb_agg(jsonb_build_object('kind', y.kind, 'status', y.status, 'amount_cents', y.amount_cents, 'captured_cents', y.captured_cents, 'card', y.card_brand || ' ' || y.card_last4, 'funding', y.card_funding, 'charge_id', y.charge_id, 'at', y.created_at) order by y.created_at), '[]'::jsonb)
          from app.payment y where y.reference in (q.number, c.number)),
        'decided_by', (select name from app.staff where id = c.decided_by))) else '{}'::jsonb end
  from app.claim c join app.charge_type t on t.code = c.kind join app.rent_request q on q.id = c.request_id join app.listing l on l.id = q.listing_id join app.account o on o.id = q.lister_id join app.account r on r.id = q.renter_id
  where c.id = p_claim $$;
create function app.api_claim_kit(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  if (select app.handover_role(c.request_id, app.uuid_of(p, 'account_id')) from app.claim c where c.id = app.uuid_of(p, 'claim_id')) is null then raise exception 'That charge was not found.' using errcode = 'P0001'; end if;
  return app.claim_kit(app.uuid_of(p, 'claim_id'), false) || jsonb_build_object('role', (select app.handover_role(c.request_id, app.uuid_of(p, 'account_id')) from app.claim c where c.id = app.uuid_of(p, 'claim_id')));
end $$;
create function app.d_claim_kit(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
begin
  perform app.need_role('admin', 'trust_safety', 'finance');
  if not exists (select 1 from app.claim where id = app.uuid_of(p, 'id')) then raise exception 'That charge was not found.' using errcode = 'P0001'; end if;
  return app.claim_kit(app.uuid_of(p, 'id'), true);
end $$;

-- evidence files open for the two people on the rental and for staff, never for anyone else
select pg_temp.patch_fn('app.api_media_access(jsonb)'::regprocedure, $o$       from app.catalog_photo ph join app.catalog_item c on c.id = ph.item_id where ph.storage_key = p ->> 'key'), '{}'::jsonb)$o$,
  $n$       from app.catalog_photo ph join app.catalog_item c on c.id = ph.item_id where ph.storage_key = p ->> 'key'), '{}'::jsonb)
  || coalesce((select jsonb_build_object('ok', app.uuid_of(p, 'account_id') in (q.lister_id, q.renter_id) or coalesce((p ->> 'staff')::boolean, false), 'content_type', e.content_type, 'download', e.content_type = 'application/pdf',
       'filename', 'evidence-' || left(e.id::text, 8) || case e.content_type when 'application/pdf' then '.pdf' when 'image/png' then '.png' else '.jpg' end)
       from app.claim_evidence e join app.claim c on c.id = e.claim_id join app.rent_request q on q.id = c.request_id where e.storage_key = p ->> 'key' and e.storage_key like 'evidence/%' limit 1), '{}'::jsonb)$n$);

-- ------------------------------------------------------------------ deposits: doubled on a debit card, kept longer where charges arrive late
create function app.deposit_hold_cents(p_cents integer, p_funding text) returns integer language sql stable security definer set search_path = app, pg_temp as $$
  select case when lower(coalesce(p_funding, 'credit')) in ('debit', 'prepaid') then round(p_cents * greatest(coalesce(app.setting_int('deposit_debit_percent'), 200), 100) / 100.0)::integer else p_cents end $$;
alter table app.rent_request add column deposit_doubled boolean not null default false;
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$'amount_cents', q.deposit_cents, 'customer_id', c.customer_id$o$, $n$'amount_cents', app.deposit_hold_cents(q.deposit_cents, c.card_funding), 'customer_id', c.customer_id$n$);
select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$where q.status in ('closed', 'cancelled') and q.deposit_released_at is null and y.status = 'authorized'));$o$,
  $n$where q.status in ('closed', 'cancelled') and q.deposit_released_at is null and y.status = 'authorized'
        and not exists (select 1 from app.claim c where c.request_id = q.id and c.status in ('open', 'approved'))
        and (q.status = 'cancelled' or not app.category_has(q.listing_id, 'late_charges') or coalesce(q.returned_at, q.closed_at) < now() - make_interval(days => coalesce(app.setting_int('deposit_hold_days'), 30)))));$n$);
select pg_temp.patch_fn('app.api_deposit_result(jsonb)'::regprocedure, $o$deposit_tried_at = now(), deposit_error = null where id = app.uuid_of(p, 'id');$o$,
  $n$deposit_tried_at = now(), deposit_error = null,
      deposit_doubled = coalesce((select y.amount_cents > deposit_cents from app.payment y where y.id = app.uuid_of(p, 'payment_id')), false),
      deposit_cents = coalesce((select y.amount_cents::integer from app.payment y where y.id = app.uuid_of(p, 'payment_id')), deposit_cents) where id = app.uuid_of(p, 'id');$n$);

-- ------------------------------------------------------------------ extensions: keep it longer
create sequence app.extension_number start 1001;
create table app.rental_extension (
  id          uuid primary key default gen_random_uuid(),
  number      text not null unique default ('AJE-' || nextval('app.extension_number')),
  request_id  uuid not null references app.rent_request (id) on delete cascade,
  old_end     date not null,
  new_end     date not null,
  quote       jsonb not null,
  total_cents integer not null check (total_cents > 0),
  currency    text not null,
  status      text not null default 'asked' check (status in ('asked', 'accepted', 'declined', 'lapsed', 'paid', 'failed', 'cancelled')),
  answered_at timestamptz,
  payment_id  uuid references app.payment (id) on delete set null,
  tried_at    timestamptz,
  error       text check (length(error) <= 300),
  created_at  timestamptz not null default now(),
  check (new_end > old_end)
);
create index rental_extension_request on app.rental_extension (request_id, created_at desc);
create index rental_extension_payment on app.rental_extension (payment_id);
create unique index rental_extension_open on app.rental_extension (request_id) where status in ('asked', 'accepted');

create function app.extension_json(x app.rental_extension) returns jsonb language sql stable as $$
  select jsonb_build_object('id', x.id, 'number', x.number, 'old_end', x.old_end, 'new_end', x.new_end, 'days', x.new_end - x.old_end, 'total_cents', x.total_cents, 'currency', x.currency, 'status', x.status,
    'subtotal_cents', (x.quote ->> 'subtotal_cents')::integer, 'renter_fee_cents', (x.quote ->> 'renter_fee_cents')::integer, 'tax_cents', (x.quote ->> 'tax_cents')::integer, 'lister_earnings_cents', (x.quote ->> 'lister_earnings_cents')::integer,
    'error', x.error, 'created_at', x.created_at) $$;

create function app.api_extension_ask(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.rent_request; l app.listing; x app.rental_extension; v_end date; v_quote jsonb; o app.account; r app.account;
begin
  if not app.setting_bool('extensions_on') then raise exception 'Extensions are not available right now.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = app.uuid_of(p, 'id') and renter_id = app.uuid_of(p, 'account_id') for update;
  if q.id is null then raise exception 'That rental was not found.' using errcode = 'P0001'; end if;
  if q.status not in ('confirmed', 'active') then raise exception 'A rental can be extended once it is confirmed and before it is returned.' using errcode = 'P0001'; end if;
  if q.start_at is not null then raise exception 'Rentals by the hour cannot be extended here. Send a new request for the extra time.' using errcode = 'P0001'; end if;
  begin v_end := (p ->> 'end')::date; exception when others then raise exception 'Choose the new last day.' using errcode = 'P0001'; end;
  if v_end is null or v_end <= q.end_date then raise exception 'Choose a day after %.', to_char(q.end_date, 'FMMonth FMDD') using errcode = 'P0001'; end if;
  if v_end > q.end_date + 60 then raise exception 'An extension can add up to 60 days. Send a new request for longer.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.rental_extension e where e.request_id = q.id and e.status in ('asked', 'accepted')) then raise exception 'An extension is already waiting on this rental.' using errcode = 'P0001'; end if;
  if not exists (select 1 from app.payment_customer k where k.party_id = q.renter_id and k.method_id is not null) then raise exception 'Add a card to your account first: an extension is charged to the card on file.' using errcode = 'P0001'; end if;
  select * into l from app.listing where id = q.listing_id;
  if app.units_free(l, q.end_date + 1, v_end, null, null, q.id) < q.units then raise exception 'The item is booked by someone else in those days. Choose an earlier day.' using errcode = 'P0001'; end if;
  v_quote := app.quote(l, q.end_date + 1, v_end, q.units);
  insert into app.rental_extension (request_id, old_end, new_end, quote, total_cents, currency, status, answered_at)
    values (q.id, q.end_date, v_end, v_quote, (v_quote ->> 'total_cents')::integer, q.currency, case when l.instant_book then 'accepted' else 'asked' end, case when l.instant_book then now() end) returning * into x;
  select * into o from app.account where id = q.lister_id; select * into r from app.account where id = q.renter_id;
  perform app.act('request', 'An extension was asked on ' || q.number, '/staff/requests/' || q.id, 'extension', 'request', q.id::text);
  return jsonb_build_object('extension', app.extension_json(x), 'notices', jsonb_build_array(
    jsonb_build_object('code', case when x.status = 'accepted' then 'lister_extension_booked' else 'lister_extension_asked' end, 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'renter', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id,
      'old_end', x.old_end, 'new_end', x.new_end, 'days', x.new_end - x.old_end, 'lister_earnings_cents', (v_quote ->> 'lister_earnings_cents')::integer, 'currency', q.currency, 'answer_hours', app.setting_int('extension_answer_hours')))));
end $$;

create function app.api_extension_answer(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.rental_extension; q app.rent_request; l app.listing; r app.account; v_ok boolean := coalesce((p ->> 'accept')::boolean, false); v_who text;
begin
  select e.* into x from app.rental_extension e join app.rent_request q2 on q2.id = e.request_id where e.id = app.uuid_of(p, 'extension_id') and e.status = 'asked' and app.uuid_of(p, 'account_id') in (q2.lister_id, q2.renter_id) for update of e;
  if x.id is null then raise exception 'That extension is already answered.' using errcode = 'P0001'; end if;
  select * into q from app.rent_request where id = x.request_id; select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id;
  v_who := case when app.uuid_of(p, 'account_id') = q.lister_id then 'lister' else 'renter' end;
  if v_who = 'renter' then
    update app.rental_extension set status = 'cancelled', answered_at = now() where id = x.id returning * into x;
    return jsonb_build_object('extension', app.extension_json(x), 'notices', '[]'::jsonb);
  end if;
  if v_ok and app.units_free(l, x.old_end + 1, x.new_end, null, null, q.id) < q.units then v_ok := false; end if;
  update app.rental_extension set status = case when v_ok then 'accepted' else 'declined' end, answered_at = now() where id = x.id returning * into x;
  return jsonb_build_object('extension', app.extension_json(x), 'notices', case when v_ok then '[]'::jsonb else jsonb_build_array(
    jsonb_build_object('code', 'renter_extension_declined', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'old_end', x.old_end, 'new_end', x.new_end))) end);
end $$;

-- the minute job: asks nobody answered lapse; accepted ones are charged to the card on file
create function app.api_extensions_due(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_notices jsonb := '[]'; x record;
begin
  for x in update app.rental_extension e set status = 'lapsed', answered_at = now() from app.rent_request q, app.account r, app.listing l
     where q.id = e.request_id and r.id = q.renter_id and l.id = q.listing_id and e.status = 'asked'
       and (e.created_at < now() - make_interval(hours => coalesce(app.setting_int('extension_answer_hours'), 12)) or q.status not in ('confirmed', 'active'))
     returning r.email, r.name, l.title, q.number, q.id, e.old_end, e.new_end loop
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'renter_extension_declined', 'to', jsonb_build_array(x.email), 'data', jsonb_build_object('first', app.first_name(x.name), 'title', x.title, 'number', x.number, 'id', x.id, 'old_end', x.old_end, 'new_end', x.new_end, 'lapsed', true)));
  end loop;
  return jsonb_build_object('notices', v_notices, 'charges', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'party_id', q.renter_id, 'amount_cents', e.total_cents, 'currency', lower(e.currency), 'customer_id', k.customer_id, 'method_id', k.method_id)), '[]'::jsonb)
    from app.rental_extension e join app.rent_request q on q.id = e.request_id join app.payment_customer k on k.party_id = q.renter_id
    where e.status = 'accepted' and e.payment_id is null and k.method_id is not null and (e.tried_at is null or e.tried_at < now() - interval '6 hours')));
end $$;

create function app.api_extension_result(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare x app.rental_extension; q app.rent_request; l app.listing; r app.account; o app.account; y app.payment; v jsonb;
begin
  select * into x from app.rental_extension where id = app.uuid_of(p, 'id') and status = 'accepted' for update;
  if x.id is null then return jsonb_build_object('notices', '[]'::jsonb); end if;
  select * into q from app.rent_request where id = x.request_id for update; select * into l from app.listing where id = q.listing_id; select * into r from app.account where id = q.renter_id; select * into o from app.account where id = q.lister_id;
  select * into y from app.payment where id = app.uuid_of(p, 'payment_id') and status = 'succeeded' and reference = x.number;
  if y.id is null then
    update app.rental_extension set status = 'failed', tried_at = now(), error = left(coalesce(p ->> 'error', 'The card was not charged.'), 300) where id = x.id returning * into x;
    return jsonb_build_object('notices', jsonb_build_array(jsonb_build_object('code', 'renter_extension_failed', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id,
      'old_end', x.old_end, 'new_end', x.new_end, 'total_cents', x.total_cents, 'currency', x.currency))));
  end if;
  v := x.quote;
  update app.rental_extension set status = 'paid', payment_id = y.id, tried_at = now(), error = null where id = x.id returning * into x;
  update app.rent_request set end_date = x.new_end, subtotal_cents = subtotal_cents + (v ->> 'subtotal_cents')::integer, renter_fee_cents = renter_fee_cents + (v ->> 'renter_fee_cents')::integer,
      tax_cents = tax_cents + (v ->> 'tax_cents')::integer, total_cents = coalesce(total_cents, 0) + (v ->> 'total_cents')::integer, commission_cents = coalesce(commission_cents, 0) + (v ->> 'commission_cents')::integer,
      lister_earnings_cents = coalesce(lister_earnings_cents, 0) + (v ->> 'lister_earnings_cents')::integer, billable_days = case when billable_days is not null then billable_days + coalesce((v ->> 'billable_days')::integer, x.new_end - x.old_end) end,
      reminded_return_at = null, late_first_at = null, late_final_at = null where id = q.id returning * into q;
  insert into app.audit_log (actor, action, subject, detail) values ('system', 'rental.extended', q.id::text, jsonb_build_object('extension', x.number, 'old_end', x.old_end, 'new_end', x.new_end, 'total_cents', x.total_cents));
  return jsonb_build_object('notices', jsonb_build_array(
    jsonb_build_object('code', 'renter_extension_confirmed', 'to', jsonb_build_array(r.email), 'data', jsonb_build_object('first', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'old_end', x.old_end, 'new_end', x.new_end,
      'days', x.new_end - x.old_end, 'total_cents', x.total_cents, 'currency', x.currency, 'card', y.card_brand || ' ending ' || y.card_last4)),
    jsonb_build_object('code', 'lister_extension_booked', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'renter', app.first_name(r.name), 'title', l.title, 'number', q.number, 'id', q.id, 'old_end', x.old_end, 'new_end', x.new_end,
      'days', x.new_end - x.old_end, 'lister_earnings_cents', (v ->> 'lister_earnings_cents')::integer, 'currency', q.currency, 'paid', true))));
end $$;

create function app.api_extension_view(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('role', app.handover_role(q.id, app.uuid_of(p, 'account_id')), 'on', app.setting_bool('extensions_on'), 'end_date', q.end_date,
    'can_ask', q.renter_id = app.uuid_of(p, 'account_id') and q.status in ('confirmed', 'active') and q.start_at is null and app.setting_bool('extensions_on')
      and not exists (select 1 from app.rental_extension e where e.request_id = q.id and e.status in ('asked', 'accepted')),
    'extensions', (select coalesce(jsonb_agg(app.extension_json(e) order by e.created_at desc), '[]'::jsonb) from app.rental_extension e where e.request_id = q.id))
  from app.rent_request q where q.id = app.uuid_of(p, 'id') and app.handover_role(q.id, app.uuid_of(p, 'account_id')) is not null $$;

-- ------------------------------------------------------------------ the ledger: charges and extensions
-- A charge collected from the card on file (AJX-) is the lister's in full, like the deposit hold. An extension (AJE-)
-- is split like the rental it extends: renter fee, commission, tax, the rest to the lister.
select pg_temp.patch_fn('app.ledger_parts(text,text)'::regprocedure, $o$  elsif p_ref like 'AJT-%' then$o$, $n$  elsif p_ref like 'AJX-%' then
    return (select jsonb_build_array(jsonb_build_object('a', '2000', 'party', q2.lister_id, 'cents', 1)) from app.claim c join app.rent_request q2 on q2.id = c.request_id where c.number = p_ref);
  elsif p_ref like 'AJE-%' then
    return (select jsonb_build_array(jsonb_build_object('a', '4000', 'cents', (e.quote ->> 'renter_fee_cents')::bigint), jsonb_build_object('a', '4010', 'cents', (e.quote ->> 'commission_cents')::bigint),
        jsonb_build_object('a', '2100', 'cents', (e.quote ->> 'tax_cents')::bigint), jsonb_build_object('a', '2000', 'party', q2.lister_id, 'cents', (e.quote ->> 'lister_earnings_cents')::bigint))
      from app.rental_extension e join app.rent_request q2 on q2.id = e.request_id where e.number = p_ref);
  elsif p_ref like 'AJT-%' then$n$);

-- ------------------------------------------------------------------ search reads a model name the way people type it
-- "iPhone 15 Pro", "iphone15pro" and "I-Phone 15 pro" are one key: lower case, letters and digits only.
create function app.norm_key(p text) returns text language sql immutable as $$ select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+', '', 'g') $$;
select pg_temp.patch_fn('app.api_listing_search(jsonb)'::regprocedure, $o$(v_q is null or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'$o$,
  $n$(v_q is null or (length(app.norm_key(v_q)) >= 3 and app.norm_key(l.title) like '%' || app.norm_key(v_q) || '%') or l.title ilike '%' || replace(replace(v_q, '%', ''), '_', '') || '%'$n$);

-- ------------------------------------------------------------------ the device checklist for electronics
insert into app.checklist (category_id, name, items) select 'cameras-electronics', 'Device', '[
  {"label": "Powers on and holds a charge", "photo": false},
  {"label": "Screen: no cracks, dead spots or burn-in (photo with the screen on)", "photo": true},
  {"label": "Body and corners: no dents or deep scratches (photo of front and back)", "photo": true},
  {"label": "Cameras and lenses: clear, focus and flash work", "photo": true},
  {"label": "Buttons, ports, speakers and microphone work", "photo": false},
  {"label": "Wi-Fi, Bluetooth and mobile signal connect", "photo": false},
  {"label": "Serial or IMEI matches the listing (photo of the number)", "photo": true},
  {"label": "Signed out of every account, activation lock off, no passcode", "photo": false},
  {"label": "Charger, cable, case and other accessories are there", "photo": false}]'::jsonb
  where not exists (select 1 from app.checklist where category_id = 'cameras-electronics' and account_id is null);

insert into app.api_allow (name) values ('claim_evidence_add'), ('claim_kit'), ('extension_ask'), ('extension_answer'), ('extensions_due'), ('extension_result'), ('extension_view');
insert into app.door_allow (call, name) values ('staff_do', 'claim_evidence_add'), ('staff_read', 'claim_kit');
insert into app.door_area (name, area) select x.name, a.area from (values ('claim_evidence_add'), ('claim_kit')) x (name), (select area from app.door_area where name = 'claim_decide') a;
select app.posture(array['charge_type', 'category_charge', 'claim_evidence', 'rental_extension']);
update app.schema_marker set version = 73, applied_at = now();
