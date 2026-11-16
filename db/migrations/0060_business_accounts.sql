-- Marketplace parity, part 10: business accounts (YP-42, YORENT_PARITY row 122). A renter account may belong to a
-- company: the company profile with its legal name and tax number, team members with roles (owner, booker, viewer),
-- a shared list of listings the team rents from, and rentals billed to the company on one monthly invoice with net
-- terms and a credit limit. Ajar stays the platform: the lister is paid once the company's invoice is paid; the
-- platform fees are on the invoice exactly as on a card rental. The card is still saved at checkout for the deposit.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

insert into app.setting (key, value, label, grp, is_public) values
  ('business_on', 'true', 'Business accounts: companies rent on one monthly invoice with net terms', 'payments', true),
  ('business_net_days', '30', 'Business accounts: days to pay an invoice for a newly approved company', 'payments', true),
  ('business_credit_cents', '500000', 'Business accounts: credit limit for a newly approved company, in cents', 'payments', false),
  ('business_remind_days', '3', 'Business accounts: days before an invoice is due that the company is reminded', 'payments', false),
  ('business_hold_days', '15', 'Business accounts: days overdue before the company is put on hold (no new rentals on terms)', 'payments', false);

-- ------------------------------------------------------------------ the company and its team
create table app.company (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(name) between 2 and 120),
  legal_name         text check (length(legal_name) <= 200),
  tax_number         text check (length(tax_number) <= 40),
  address            text check (length(address) <= 300),
  billing_email      text not null check (billing_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(billing_email) <= 200),
  net_days           integer not null default 30 check (net_days between 0 and 120),
  credit_limit_cents bigint not null default 0 check (credit_limit_cents between 0 and 100000000),
  status             text not null default 'pending' check (status in ('pending', 'approved', 'on_hold', 'closed')),
  created_by         uuid references app.account (id) on delete set null,
  decided_by         uuid references app.staff (id) on delete set null,
  decided_at         timestamptz,
  note               text check (length(note) <= 500),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index company_created_by on app.company (created_by);
create index company_decided_by on app.company (decided_by);
create index company_status on app.company (status);

create table app.company_member (
  company_id uuid not null references app.company (id) on delete cascade,
  account_id uuid not null unique references app.account (id) on delete cascade,
  role       text not null check (role in ('owner', 'booker', 'viewer')),
  added_by   uuid references app.account (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (company_id, account_id)
);
create index company_member_added_by on app.company_member (added_by);

create table app.company_invite (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references app.company (id) on delete cascade,
  email        text not null check (length(email) between 3 and 200),
  role         text not null check (role in ('owner', 'booker', 'viewer')),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  invited_by   uuid references app.account (id) on delete set null,
  expires_at   timestamptz not null default now() + interval '14 days',
  used_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index company_invite_company on app.company_invite (company_id);
create index company_invite_by on app.company_invite (invited_by);

-- the team's shared list: listings any member put there for the others to rent
create table app.company_listing (
  company_id uuid not null references app.company (id) on delete cascade,
  listing_id uuid not null references app.listing (id) on delete cascade,
  added_by   uuid references app.account (id) on delete set null,
  note       text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  primary key (company_id, listing_id)
);
create index company_listing_listing on app.company_listing (listing_id);
create index company_listing_added_by on app.company_listing (added_by);

-- ------------------------------------------------------------------ one invoice a month
create sequence app.company_invoice_number start 30001;
create table app.company_invoice (
  id           uuid primary key default gen_random_uuid(),
  number       text not null unique default 'AJB-' || nextval('app.company_invoice_number'),
  company_id   uuid not null references app.company (id) on delete restrict,
  period_end   date not null,
  currency     text not null,
  total_cents  bigint not null check (total_cents >= 0),
  tax_cents    bigint not null default 0,
  issued_at    timestamptz not null default now(),
  due_on       date not null,
  status       text not null default 'open' check (status in ('open', 'paid', 'void')),
  paid_at      timestamptz,
  payment_id   uuid references app.payment (id) on delete set null,
  reminded_at  timestamptz,
  overdue_at   timestamptz,
  noticed_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index company_invoice_company on app.company_invoice (company_id, status);
create index company_invoice_payment on app.company_invoice (payment_id);

alter table app.rent_request add column company_id uuid references app.company (id) on delete set null,
  add column company_invoice_id uuid references app.company_invoice (id) on delete set null,
  add column company_booked_at timestamptz;
create index rent_request_company on app.rent_request (company_id) where company_id is not null;
create index rent_request_company_invoice on app.rent_request (company_invoice_id);

alter table app.rent_request drop constraint rent_request_payment_plan_check,
  add constraint rent_request_payment_plan_check check (payment_plan in ('full', 'monthly', 'pickup', 'invoice')),
  drop constraint rent_request_payment_mode_check,
  add constraint rent_request_payment_mode_check check (payment_mode in ('payment_by_link', 'card', 'manual', 'pickup', 'invoice'));
alter table app.payment_request drop constraint payment_request_plan_check,
  add constraint payment_request_plan_check check (plan in ('full', 'monthly', 'pickup', 'invoice'));

create function app.company_of(p_account uuid) returns app.company_member language sql stable security definer set search_path = app, pg_temp as $$
  select * from app.company_member where account_id = p_account $$;

-- what the company owes now: rentals on terms not yet paid (invoiced or still to invoice)
create function app.company_open_cents(p_company uuid) returns bigint language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(sum(q.total_cents), 0)::bigint from app.rent_request q left join app.company_invoice i on i.id = q.company_invoice_id
   where q.company_id = p_company and q.payment_plan = 'invoice' and q.status <> 'cancelled' and q.paid_at is null and coalesce(i.status, 'open') = 'open' $$;

-- can this renter put this rental on the company's invoice? null when yes, else the reason
create function app.company_terms_block(p_account uuid, p_cents bigint) returns text language plpgsql stable security definer set search_path = app, pg_temp as $$
declare m app.company_member; c app.company;
begin
  if not app.setting_bool('business_on') then return 'Business accounts are switched off on Ajar for now.'; end if;
  m := app.company_of(p_account);
  if m.company_id is null then return 'Only members of a business account can rent on an invoice.'; end if;
  if m.role = 'viewer' then return 'Your company role can view rentals but not book them. Ask your company''s owner.'; end if;
  select * into c from app.company where id = m.company_id;
  if c.status = 'pending' then return 'Your business account is waiting for approval.'; end if;
  if c.status = 'on_hold' then return 'Your business account is on hold until an overdue invoice is paid.'; end if;
  if c.status <> 'approved' then return 'Your business account is closed.'; end if;
  if app.company_open_cents(c.id) + p_cents > c.credit_limit_cents then
    return format('This rental would go over your company''s credit limit of $%s ($%s is open). Pay by card, or ask us to raise the limit.',
      trim(to_char(c.credit_limit_cents / 100.0, 'FM99999990.00')), trim(to_char(app.company_open_cents(c.id) / 100.0, 'FM99999990.00')));
  end if;
  return null;
end $$;

create function app.company_json(c app.company) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'legal_name', c.legal_name, 'tax_number', c.tax_number, 'address', c.address, 'billing_email', c.billing_email,
    'net_days', c.net_days, 'credit_limit_cents', c.credit_limit_cents, 'open_cents', app.company_open_cents(c.id), 'status', c.status, 'created_at', c.created_at) $$;

-- the member's company page: profile, team, invites, shared list, invoices and what is still to invoice
create function app.api_company_get(p jsonb) returns jsonb language plpgsql stable security definer set search_path = app, pg_temp as $$
declare m app.company_member := app.company_of(app.uuid_of(p, 'account_id')); c app.company;
begin
  if m.company_id is null then
    return jsonb_build_object('company', null, 'on', app.setting_bool('business_on'), 'net_days', coalesce(app.setting_int('business_net_days'), 30),
      'invites', (select coalesce(jsonb_agg(jsonb_build_object('company', k.name, 'role', i.role)), '[]'::jsonb) from app.company_invite i join app.company k on k.id = i.company_id join app.account a on a.id = app.uuid_of(p, 'account_id')
        where lower(i.email) = lower(a.email) and i.used_at is null and i.expires_at > now() and k.status <> 'closed'));
  end if;
  select * into c from app.company where id = m.company_id;
  return jsonb_build_object('on', app.setting_bool('business_on'), 'company', app.company_json(c), 'role', m.role,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('account_id', a.id, 'name', a.name, 'email', a.email, 'role', x.role, 'since', x.created_at) order by x.role, a.name), '[]'::jsonb)
      from app.company_member x join app.account a on a.id = x.account_id where x.company_id = c.id),
    'invites', case when m.role = 'owner' then (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role, 'expires_at', i.expires_at) order by i.created_at desc), '[]'::jsonb)
      from app.company_invite i where i.company_id = c.id and i.used_at is null and i.expires_at > now()) else '[]'::jsonb end,
    'shared', (select coalesce(jsonb_agg(app.listing_card(l) || jsonb_build_object('note', s.note, 'added_by', (select name from app.account where id = s.added_by)) order by s.created_at desc), '[]'::jsonb)
      from app.company_listing s join app.listing l on l.id = s.listing_id where s.company_id = c.id and l.status = 'published'),
    'to_invoice', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'number', q.number, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date, 'total_cents', q.total_cents, 'currency', q.currency,
        'booked_by', a.name, 'status', q.status) order by q.company_booked_at), '[]'::jsonb)
      from app.rent_request q join app.listing l on l.id = q.listing_id join app.account a on a.id = q.renter_id
      where q.company_id = c.id and q.payment_plan = 'invoice' and q.company_invoice_id is null and q.status <> 'cancelled'),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'issued_at', i.issued_at, 'due_on', i.due_on, 'total_cents', i.total_cents, 'currency', i.currency, 'status', i.status, 'paid_at', i.paid_at,
        'overdue', i.status = 'open' and i.due_on < (now() at time zone 'America/Toronto')::date) order by i.issued_at desc), '[]'::jsonb) from app.company_invoice i where i.company_id = c.id));
end $$;

-- start a company (the member becomes its owner) or change its profile (owners only)
create function app.api_company_save(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); m app.company_member := app.company_of(v_me); a app.account; v_id uuid;
  v_name text := btrim(left(coalesce(p ->> 'name', ''), 120)); v_bill text := lower(btrim(left(coalesce(p ->> 'billing_email', ''), 200)));
begin
  if not app.setting_bool('business_on') then raise exception 'Business accounts are switched off on Ajar for now.' using errcode = 'P0001'; end if;
  select * into a from app.account where id = v_me and deleted_at is null;
  if a.id is null then raise exception 'Sign in to continue.' using errcode = 'P0001'; end if;
  if length(v_name) < 2 then raise exception 'Enter the company''s name.' using errcode = 'P0001'; end if;
  if v_bill = '' then v_bill := lower(a.email); end if;
  if v_bill !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter an email address for invoices.' using errcode = 'P0001'; end if;
  if m.company_id is null then
    if a.email_verified_at is null then raise exception 'Confirm your email address first.' using errcode = 'P0001'; end if;
    insert into app.company (name, legal_name, tax_number, address, billing_email, net_days, credit_limit_cents, created_by)
      values (v_name, nullif(btrim(left(p ->> 'legal_name', 200)), ''), nullif(upper(btrim(left(p ->> 'tax_number', 40))), ''), nullif(btrim(left(p ->> 'address', 300)), ''), v_bill,
        coalesce(app.setting_int('business_net_days'), 30), coalesce(app.setting_int('business_credit_cents'), 500000), v_me) returning id into v_id;
    insert into app.company_member (company_id, account_id, role) values (v_id, v_me, 'owner');
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Check and approve the business account ' || v_name, 2, 'account', 'company_review', 'finance', '/staff/companies', 'company:' || v_id)
      on conflict (subject) where done_at is null do nothing;
    perform app.act('account', a.name || ' asked for a business account for ' || v_name, '/staff/companies', 'applied', 'company', v_id::text);
    return jsonb_build_object('ok', true, 'id', v_id, 'created', true);
  end if;
  if m.role <> 'owner' then raise exception 'Only your company''s owner can change the profile.' using errcode = 'P0001'; end if;
  update app.company set name = v_name, legal_name = nullif(btrim(left(p ->> 'legal_name', 200)), ''), tax_number = nullif(upper(btrim(left(p ->> 'tax_number', 40))), ''),
    address = nullif(btrim(left(p ->> 'address', 300)), ''), billing_email = v_bill, updated_at = now() where id = m.company_id;
  return jsonb_build_object('ok', true, 'id', m.company_id, 'created', false);
end $$;

-- owners invite by email; the invite link works for the account with that email
create function app.api_company_invite(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); m app.company_member := app.company_of(v_me); c app.company; me app.account;
  v_email text := lower(btrim(left(coalesce(p ->> 'email', ''), 200))); v_role text := coalesce(nullif(p ->> 'role', ''), 'booker');
begin
  if m.role is distinct from 'owner' then raise exception 'Only your company''s owner can invite people.' using errcode = 'P0001'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter their email address.' using errcode = 'P0001'; end if;
  if v_role not in ('owner', 'booker', 'viewer') then raise exception 'Choose a role.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'token_sha256', '') !~ '^[0-9a-f]{64}$' then raise exception 'That did not work. Try again.' using errcode = 'P0001'; end if;
  if exists (select 1 from app.company_member x join app.account a on a.id = x.account_id where lower(a.email) = v_email) then raise exception 'That person is already on a business account.' using errcode = 'P0001'; end if;
  if (select count(*) from app.company_invite where company_id = m.company_id and created_at > now() - interval '1 day') >= 30 then raise exception 'That is a lot of invites for one day. Try again tomorrow.' using errcode = 'P0001'; end if;
  select * into c from app.company where id = m.company_id; select * into me from app.account where id = v_me;
  update app.company_invite set expires_at = now() where company_id = c.id and lower(email) = v_email and used_at is null;
  insert into app.company_invite (company_id, email, role, token_sha256, invited_by) values (c.id, v_email, v_role, p ->> 'token_sha256', v_me);
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'company_invite', 'to', jsonb_build_array(v_email),
    'data', jsonb_build_object('company', c.name, 'by', me.name, 'role', v_role, 'token', p ->> 'token'))));
end $$;

create function app.api_company_join(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); i app.company_invite; a app.account;
begin
  select * into a from app.account where id = v_me;
  select * into i from app.company_invite where token_sha256 = coalesce(p ->> 'token_sha256', '') for update;
  if i.id is null or i.used_at is not null or i.expires_at <= now() then raise exception 'This invite has expired or was already used. Ask for a new one.' using errcode = 'P0001'; end if;
  if lower(a.email) <> lower(i.email) then raise exception 'This invite is for %. Sign in with that email to join.', i.email using errcode = 'P0001'; end if;
  if exists (select 1 from app.company_member where account_id = v_me) then raise exception 'You are already on a business account. Leave it first.' using errcode = 'P0001'; end if;
  if (select status from app.company where id = i.company_id) = 'closed' then raise exception 'That business account is closed.' using errcode = 'P0001'; end if;
  insert into app.company_member (company_id, account_id, role, added_by) values (i.company_id, v_me, i.role, i.invited_by);
  update app.company_invite set used_at = now() where id = i.id;
  return jsonb_build_object('ok', true, 'company', (select name from app.company where id = i.company_id), 'role', i.role);
end $$;

-- owners change roles or remove people; anyone can leave; the last owner cannot go
create function app.api_company_member(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); m app.company_member := app.company_of(v_me); t app.company_member; v_who uuid := app.uuid_of(p, 'member_id'); v_act text := coalesce(p ->> 'action', '');
begin
  if m.company_id is null then raise exception 'You are not on a business account.' using errcode = 'P0001'; end if;
  if v_act = 'cancel_invite' then
    if m.role <> 'owner' then raise exception 'Only your company''s owner can do this.' using errcode = 'P0001'; end if;
    update app.company_invite set expires_at = now() where id = app.uuid_of(p, 'invite_id') and company_id = m.company_id and used_at is null;
    return jsonb_build_object('ok', true);
  end if;
  select * into t from app.company_member where company_id = m.company_id and account_id = coalesce(v_who, v_me);
  if t.account_id is null then raise exception 'That person is not on your team.' using errcode = 'P0001'; end if;
  if t.account_id <> v_me and m.role <> 'owner' then raise exception 'Only your company''s owner can change the team.' using errcode = 'P0001'; end if;
  if v_act = 'remove' then
    if t.role = 'owner' and (select count(*) from app.company_member where company_id = m.company_id and role = 'owner') = 1 then raise exception 'Name another owner first: a company needs one.' using errcode = 'P0001'; end if;
    delete from app.company_member where company_id = m.company_id and account_id = t.account_id;
  elsif v_act in ('owner', 'booker', 'viewer') then
    if m.role <> 'owner' then raise exception 'Only your company''s owner can change roles.' using errcode = 'P0001'; end if;
    if t.role = 'owner' and v_act <> 'owner' and (select count(*) from app.company_member where company_id = m.company_id and role = 'owner') = 1 then raise exception 'Name another owner first: a company needs one.' using errcode = 'P0001'; end if;
    update app.company_member set role = v_act where company_id = m.company_id and account_id = t.account_id;
  else raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- the team's shared list (bookers and owners add or remove; viewers read it)
create function app.api_company_list(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_me uuid := app.uuid_of(p, 'account_id'); m app.company_member := app.company_of(v_me); v_l uuid := app.uuid_of(p, 'listing_id');
begin
  if m.company_id is null then raise exception 'Join or start a business account first.' using errcode = 'P0001'; end if;
  if m.role = 'viewer' then raise exception 'Your company role can view the list but not change it.' using errcode = 'P0001'; end if;
  if coalesce((p ->> 'on')::boolean, true) then
    if not exists (select 1 from app.listing where id = v_l and status = 'published') then raise exception 'That listing was not found.' using errcode = 'P0001'; end if;
    insert into app.company_listing (company_id, listing_id, added_by, note) values (m.company_id, v_l, v_me, nullif(btrim(left(p ->> 'note', 200)), ''))
      on conflict (company_id, listing_id) do update set note = coalesce(excluded.note, app.company_listing.note);
  else delete from app.company_listing where company_id = m.company_id and listing_id = v_l; end if;
  return jsonb_build_object('ok', true, 'on', exists (select 1 from app.company_listing where company_id = m.company_id and listing_id = v_l));
end $$;

-- one invoice: what it covers, for the company's members (and the PDF-style print page)
create function app.api_company_invoice(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('number', i.number, 'issued_at', i.issued_at, 'due_on', i.due_on, 'period_end', i.period_end, 'total_cents', i.total_cents, 'tax_cents', i.tax_cents, 'currency', i.currency,
    'status', i.status, 'paid_at', i.paid_at, 'company', app.company_json(c), 'base_currency', app.base_currency(),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('number', q.number, 'title', l.title, 'start_date', q.start_date, 'end_date', q.end_date, 'booked_by', a.name, 'rental_cents', q.subtotal_cents,
       'fees_cents', coalesce(q.renter_fee_cents, 0) + coalesce(q.handoff_cents, 0), 'tax_cents', coalesce(q.tax_cents, 0), 'total_cents', q.total_cents) order by q.start_date, q.number), '[]'::jsonb)
      from app.rent_request q join app.listing l on l.id = q.listing_id join app.account a on a.id = q.renter_id where q.company_invoice_id = i.id))
  from app.company_invoice i join app.company c on c.id = i.company_id join app.company_member m on m.company_id = c.id and m.account_id = app.uuid_of(p, 'account_id')
  where i.id = app.uuid_of(p, 'id') $$;

-- ------------------------------------------------------------------ checkout on the company's invoice
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  if v_plan not in ('full', 'monthly', 'pickup') then raise exception 'Choose how to pay.' using errcode = 'P0001'; end if;$o$,
  $n$  if v_plan not in ('full', 'monthly', 'pickup', 'invoice') then raise exception 'Choose how to pay.' using errcode = 'P0001'; end if;
  -- on the company's invoice (YP-42): a member who can book, an approved company, inside its credit limit; the card is saved for the deposit
  if v_plan = 'invoice' and app.company_terms_block(v.renter_id, v.total_cents) is not null then raise exception '%', app.company_terms_block(v.renter_id, v.total_cents) using errcode = 'P0001'; end if;$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  if v_plan <> 'pickup' and v.currency$o$, $n$  if v_plan not in ('pickup', 'invoice') and v.currency$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$  v_amount := case v_plan when 'pickup' then 0 when$o$, $n$  v_amount := case v_plan when 'pickup' then 0 when 'invoice' then 0 when$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$v.renter_id, case when v_plan = 'pickup' then 'setup' else 'charge' end, v_amount$o$, $n$v.renter_id, case when v_plan in ('pickup', 'invoice') then 'setup' else 'charge' end, v_amount$n$);
select pg_temp.patch_fn('app.api_pay_begin(jsonb)'::regprocedure, $o$'amount_cents', v_amount, 'kind', case when v_plan = 'pickup' then 'setup' else 'charge' end,$o$, $n$'amount_cents', v_amount, 'kind', case when v_plan in ('pickup', 'invoice') then 'setup' else 'charge' end,$n$);

select pg_temp.patch_fn('app.api_rental_money(jsonb)'::regprocedure, $o$    'pickup', app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup,$o$,
  $n$    'pickup', app.setting_bool('pay_at_pickup_on') and l.pay_at_pickup,
    'company', case when q.company_id is not null then (select jsonb_build_object('name', c.name, 'invoice', i.number, 'due_on', i.due_on, 'invoice_status', i.status) from app.company c left join app.company_invoice i on i.id = q.company_invoice_id where c.id = q.company_id)
      when q.renter_id = app.uuid_of(p, 'account_id') and q.status = 'accepted' and app.company_terms_block(q.renter_id, coalesce(q.total_cents, 0)) is null
      then (select jsonb_build_object('name', c.name, 'net_days', c.net_days, 'offer', true) from app.company c join app.company_member m on m.company_id = c.id where m.account_id = q.renter_id) end,$n$);

-- the card is saved: the rental is booked on the company's terms
create function app.rental_company_booked() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.rent_request; m app.company_member;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' and new.kind = 'setup' and new.plan = 'invoice' then
    select * into m from app.company_member where account_id = new.party_id;
    update app.rent_request set status = 'confirmed', payment_mode = 'invoice', payment_plan = 'invoice', company_id = m.company_id, company_booked_at = now()
     where number = new.reference and status = 'accepted' returning * into v;
    if v.id is not null then
      update app.todo set done_at = now() where subject = 'request:' || v.id and done_at is null;
      perform app.act('request', 'Rental ' || v.number || ' is booked on a company invoice', '/staff/requests/' || v.id, 'paid', 'rent_request', v.id::text);
      perform app.live_bump(array['requests']);
    end if;
  end if;
  return new;
end $$;
create trigger payment_request_company after update of status on app.payment_request for each row execute function app.rental_company_booked();

-- issue one invoice per company and currency for the rentals booked on terms before p_before (the tick passes the 1st of this month)
create function app.company_issue(p_company uuid, p_before timestamptz) returns integer language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.company; r record; v_id uuid; n integer := 0; v_today date := (now() at time zone 'America/Toronto')::date;
begin
  select * into c from app.company where id = p_company for update;
  for r in select q.currency, sum(q.total_cents) total, sum(coalesce(q.tax_cents, 0) + coalesce(q.handoff_tax_cents, 0)) tax, array_agg(q.id) ids from app.rent_request q
            where q.company_id = c.id and q.payment_plan = 'invoice' and q.company_invoice_id is null and q.status <> 'cancelled' and q.company_booked_at < p_before group by q.currency loop
    insert into app.company_invoice (company_id, period_end, currency, total_cents, tax_cents, due_on) values (c.id, (p_before at time zone 'America/Toronto')::date - 1, r.currency, r.total, r.tax, v_today + c.net_days) returning id into v_id;
    update app.rent_request set company_invoice_id = v_id where id = any (r.ids);
    n := n + 1;
  end loop;
  return n;
end $$;

-- the money tick's company work: issue last month's invoices, remind, chase overdue, put on hold; returns the notices
create function app.company_tick() returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_notices jsonb := '[]'::jsonb; r record; v_today date := (now() at time zone 'America/Toronto')::date; v_month timestamptz := (date_trunc('month', now() at time zone 'America/Toronto')) at time zone 'America/Toronto';
begin
  for r in select distinct company_id from app.rent_request where company_id is not null and payment_plan = 'invoice' and company_invoice_id is null and status <> 'cancelled' and company_booked_at < v_month loop
    perform app.company_issue(r.company_id, v_month);
  end loop;
  -- newly issued: the billing email gets the invoice
  for r in update app.company_invoice i set noticed_at = now() from app.company c where c.id = i.company_id and i.noticed_at is null returning i.*, c.name, c.billing_email loop
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'company_invoice_issued', 'to', jsonb_build_array(r.billing_email), 'data', jsonb_build_object('company', r.name, 'number', r.number, 'id', r.id,
      'total_cents', r.total_cents, 'currency', r.currency, 'due_on', r.due_on, 'rental_count', (select count(*) from app.rent_request where company_invoice_id = r.id))));
  end loop;
  -- a few days before it is due
  for r in update app.company_invoice i set reminded_at = now() from app.company c where c.id = i.company_id and i.status = 'open' and i.reminded_at is null
            and i.due_on <= v_today + coalesce(app.setting_int('business_remind_days'), 3) and i.due_on >= v_today returning i.*, c.name, c.billing_email loop
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'company_invoice_soon', 'to', jsonb_build_array(r.billing_email), 'data', jsonb_build_object('company', r.name, 'number', r.number, 'id', r.id,
      'total_cents', r.total_cents, 'currency', r.currency, 'due_on', r.due_on)));
  end loop;
  -- overdue: the company hears once and Finance gets a to do
  for r in update app.company_invoice i set overdue_at = now() from app.company c where c.id = i.company_id and i.status = 'open' and i.overdue_at is null and i.due_on < v_today returning i.*, c.name, c.billing_email loop
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'company_invoice_overdue', 'to', jsonb_build_array(r.billing_email), 'data', jsonb_build_object('company', r.name, 'number', r.number, 'id', r.id,
      'total_cents', r.total_cents, 'currency', r.currency, 'due_on', r.due_on, 'hold_days', coalesce(app.setting_int('business_hold_days'), 15))));
    insert into app.todo (title, priority, source, kind, role, url, subject) values ('Invoice ' || r.number || ' from ' || r.name || ' is overdue: chase the payment', 1, 'account', 'company_overdue', 'finance', '/staff/companies', 'company_invoice:' || r.id)
      on conflict (subject) where done_at is null do nothing;
  end loop;
  -- long overdue: no new rentals on terms until it is paid
  for r in update app.company c set status = 'on_hold', note = 'Put on hold: invoice overdue', updated_at = now() where c.status = 'approved'
            and exists (select 1 from app.company_invoice i where i.company_id = c.id and i.status = 'open' and i.due_on < v_today - coalesce(app.setting_int('business_hold_days'), 15)) returning c.* loop
    v_notices := v_notices || jsonb_build_array(jsonb_build_object('code', 'company_on_hold', 'to', jsonb_build_array(r.billing_email), 'data', jsonb_build_object('company', r.name)));
  end loop;
  return v_notices;
end $$;

select pg_temp.patch_fn('app.api_tick_money(jsonb)'::regprocedure, $o$  return jsonb_build_object('notices', v_notices,$o$, $n$  -- business accounts (YP-42): booked on terms, invoices issued, reminders, overdue and hold
  for r in update app.rent_request q set paid_notice_at = now() where q.payment_plan = 'invoice' and q.status = 'confirmed' and q.paid_notice_at is null returning q.* loop
    v_notices := v_notices || (select jsonb_build_array(
      jsonb_build_object('code', 'company_rental_booked', 'to', jsonb_build_array(a.email), 'data', jsonb_build_object('first', app.first_name(a.name), 'company', c.name, 'title', l.title, 'id', r.id, 'number', r.number,
        'start_date', r.start_date, 'end_date', r.end_date, 'total_cents', r.total_cents, 'deposit_cents', r.deposit_cents, 'currency', r.currency)),
      jsonb_build_object('code', 'lister_booked_company', 'to', jsonb_build_array(o.email), 'data', jsonb_build_object('first', app.first_name(o.name), 'company', c.name, 'title', l.title, 'id', r.id, 'number', r.number,
        'start_date', r.start_date, 'end_date', r.end_date, 'total_cents', r.lister_earnings_cents, 'currency', r.currency)))
      from app.account a, app.account o, app.listing l, app.company c where a.id = r.renter_id and o.id = r.lister_id and l.id = r.listing_id and c.id = r.company_id);
  end loop;
  v_notices := v_notices || app.company_tick();
  return jsonb_build_object('notices', v_notices,$n$);

-- lister payouts wait for the company's invoice to be paid: rentals on terms carry no payment until then (payment_id
-- stays empty, so withdrawals and balances skip them), and the company's payment books every rental on it.
-- The ledger (0058): the invoice payment (AJB-) is split over the rentals on it like any rental payment.
select pg_temp.patch_fn('app.ledger_parts(text,text)'::regprocedure, $o$  elsif p_ref like 'AJC-%' then$o$, $n$  elsif p_ref like 'AJB-%' then
    for r in select q2 from app.rent_request q2 join app.company_invoice i on i.id = q2.company_invoice_id where i.number = p_ref loop
      v_out := v_out || app.ledger_alloc(coalesce((r.q2).total_cents, 0), app.ledger_rental_parts(r.q2));
    end loop;
    return case when jsonb_array_length(v_out) = 0 then null else v_out end;
  elsif p_ref like 'AJC-%' then$n$);

-- ------------------------------------------------------------------ staff: approve, set terms, issue, record payment
create function app.d_companies(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('defaults', jsonb_build_object('net_days', coalesce(app.setting_int('business_net_days'), 30), 'credit_cents', coalesce(app.setting_int('business_credit_cents'), 500000)),
    'rows', (select coalesce(jsonb_agg(app.company_json(c) || jsonb_build_object('members', (select count(*) from app.company_member m where m.company_id = c.id),
      'owner', (select a.name || ' (' || a.email || ')' from app.company_member m join app.account a on a.id = m.account_id where m.company_id = c.id and m.role = 'owner' order by m.created_at limit 1),
      'note', c.note, 'to_invoice', (select count(*) from app.rent_request q where q.company_id = c.id and q.payment_plan = 'invoice' and q.company_invoice_id is null and q.status <> 'cancelled'))
      order by (c.status = 'pending') desc, c.created_at desc), '[]'::jsonb) from app.company c),
    'invoices', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'number', i.number, 'company', c.name, 'issued_at', i.issued_at, 'due_on', i.due_on, 'total_cents', i.total_cents, 'currency', i.currency, 'status', i.status, 'paid_at', i.paid_at,
      'overdue', i.status = 'open' and i.due_on < (now() at time zone 'America/Toronto')::date) order by (i.status = 'open') desc, i.due_on), '[]'::jsonb)
      from (select * from app.company_invoice order by issued_at desc limit 300) i join app.company c on c.id = i.company_id)) $$;

create function app.d_company_decide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare c app.company; v_act text := coalesce(p ->> 'action', ''); v_net integer; v_limit bigint; v_n integer;
begin
  perform app.need_role('admin', 'finance');
  select * into c from app.company where id = app.uuid_of(p, 'id') for update;
  if c.id is null then raise exception 'That company was not found.' using errcode = 'P0001'; end if;
  if v_act in ('approve', 'terms') then
    v_net := coalesce(nullif(p ->> 'net_days', '')::integer, c.net_days);
    v_limit := coalesce(round(nullif(p ->> 'credit', '')::numeric * 100)::bigint, c.credit_limit_cents);
    if v_net not between 0 and 120 then raise exception 'Net days are 0 to 120.' using errcode = 'P0001'; end if;
    if v_limit not between 0 and 100000000 then raise exception 'Enter a credit limit up to $1,000,000.' using errcode = 'P0001'; end if;
    update app.company set net_days = v_net, credit_limit_cents = v_limit, status = case when v_act = 'approve' then 'approved' else status end,
      decided_by = app.me(), decided_at = case when v_act = 'approve' then now() else decided_at end, note = case when v_act = 'approve' then null else note end, updated_at = now() where id = c.id;
    if v_act = 'approve' then update app.todo set done_at = now() where subject = 'company:' || c.id and done_at is null; end if;
  elsif v_act in ('hold', 'close', 'reopen') then
    update app.company set status = case v_act when 'hold' then 'on_hold' when 'close' then 'closed' else 'approved' end, note = nullif(btrim(left(p ->> 'note', 500)), ''), decided_by = app.me(), updated_at = now() where id = c.id;
    update app.todo set done_at = now() where subject = 'company:' || c.id and done_at is null;
  elsif v_act = 'issue' then
    v_n := app.company_issue(c.id, now());
    if v_n = 0 then raise exception 'Nothing is waiting to be invoiced for this company.' using errcode = 'P0001'; end if;
  else raise exception 'Unknown action.' using errcode = 'P0001'; end if;
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'company.' || v_act, c.id::text, jsonb_build_object('net_days', v_net, 'credit_limit_cents', v_limit));
  return jsonb_build_object('ok', true, 'notices', case when v_act = 'approve' and c.status = 'pending' then jsonb_build_array(jsonb_build_object('code', 'company_approved', 'to', jsonb_build_array(c.billing_email),
    'data', jsonb_build_object('company', c.name, 'net_days', v_net, 'credit_cents', v_limit))) else '[]'::jsonb end);
exception when invalid_text_representation then raise exception 'Enter whole days and a dollar amount.' using errcode = 'P0001';
end $$;

-- the company paid an invoice (bank transfer, cheque, card by phone): one recorded payment books every rental on it
-- as paid, and their listers are paid when each rental closes, as with a card rental
create function app.d_company_paid(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare i app.company_invoice; c app.company; v_pay uuid; v_method text := coalesce(p ->> 'method', 'bank');
begin
  perform app.need_role('admin', 'finance');
  select * into i from app.company_invoice where id = app.uuid_of(p, 'id') for update;
  if i.id is null then raise exception 'That invoice was not found.' using errcode = 'P0001'; end if;
  if i.status <> 'open' then raise exception 'This invoice is already %.', i.status using errcode = 'P0001'; end if;
  if v_method not in ('etransfer', 'cheque', 'bank', 'cash', 'other') then raise exception 'Choose how the company paid.' using errcode = 'P0001'; end if;
  select * into c from app.company where id = i.company_id;
  if i.total_cents > 0 then
    insert into app.payment (reference, party_id, kind, method, status, amount_cents, captured_cents, currency, note, recorded_by)
      values (i.number, (select account_id from app.company_member where company_id = c.id and role = 'owner' order by created_at limit 1), 'manual', v_method, 'succeeded', i.total_cents, i.total_cents, lower(i.currency),
        left(coalesce(nullif(btrim(p ->> 'note'), ''), 'Company invoice ' || i.number), 500), app.me()) returning id into v_pay;
  end if;
  update app.company_invoice set status = 'paid', paid_at = now(), payment_id = v_pay where id = i.id;
  update app.rent_request set paid_at = now(), payment_id = v_pay, paid_notice_at = coalesce(paid_notice_at, now()) where company_invoice_id = i.id and paid_at is null;
  update app.todo set done_at = now() where subject = 'company_invoice:' || i.id and done_at is null;
  -- paid up: a company put on hold for overdue invoices is open again when nothing else is overdue
  update app.company set status = 'approved', note = null, updated_at = now() where id = c.id and status = 'on_hold' and note = 'Put on hold: invoice overdue'
    and not exists (select 1 from app.company_invoice x where x.company_id = c.id and x.status = 'open' and x.due_on < (now() at time zone 'America/Toronto')::date - coalesce(app.setting_int('business_hold_days'), 15));
  insert into app.audit_log (actor, action, subject, detail) values (app.me()::text, 'company.invoice_paid', i.id::text, jsonb_build_object('number', i.number, 'amount_cents', i.total_cents, 'method', v_method));
  return jsonb_build_object('ok', true, 'notices', jsonb_build_array(jsonb_build_object('code', 'company_invoice_paid', 'to', jsonb_build_array(c.billing_email),
    'data', jsonb_build_object('company', c.name, 'number', i.number, 'id', i.id, 'total_cents', i.total_cents, 'currency', i.currency))));
end $$;

select pg_temp.patch_fn('app.api_listing_get(jsonb)'::regprocedure, $o$'saved', exists (select 1 from app.saved_listing s where s.listing_id = l.id and s.account_id = v_viewer),$o$,
  $n$'saved', exists (select 1 from app.saved_listing s where s.listing_id = l.id and s.account_id = v_viewer),
  'team_list', case when exists (select 1 from app.company_member m where m.account_id = v_viewer and m.role <> 'viewer') then exists (select 1 from app.company_listing c join app.company_member m on m.company_id = c.company_id where m.account_id = v_viewer and c.listing_id = l.id) end,$n$);

insert into app.api_allow (name) values ('company_get'), ('company_save'), ('company_invite'), ('company_join'), ('company_member'), ('company_list'), ('company_invoice');
insert into app.door_allow (call, name) values ('staff_read', 'companies'), ('staff_do', 'company_decide'), ('staff_do', 'company_paid');
insert into app.door_area (name, area) values ('companies', 'payments'), ('company_decide', 'payments'), ('company_paid', 'payments');
select app.posture(array['company', 'company_member', 'company_invite', 'company_listing', 'company_invoice']);
update app.schema_marker set version = 60, applied_at = now();
