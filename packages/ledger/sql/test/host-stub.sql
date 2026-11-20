-- The host contract of @almash/ledger, as the smallest database that satisfies it. A business built on the Almash kit
-- already has all of this; the package's own test suite runs on this stub so the ledger never leans on one brand.
create schema app;
create table app.staff (id uuid primary key default gen_random_uuid(), name text not null, email text not null, role text not null);
create table app.account (id uuid primary key default gen_random_uuid(), name text not null, email text);
create table app.setting (key text primary key, value jsonb not null);
create function app.setting_bool(p_key text) returns boolean language sql stable as $$ select coalesce((select (value #>> '{}')::boolean from app.setting where key = p_key), false) $$;
create function app.setting_int(p_key text) returns integer language sql stable as $$ select (select (value #>> '{}')::integer from app.setting where key = p_key) $$;
-- who is acting: the staff id the server set for this call
create function app.me() returns uuid language sql stable as $$ select nullif(current_setting('app.staff_id', true), '')::uuid $$;
create function app.need_role(variadic p_roles text[]) returns void language plpgsql stable as $$
begin if not exists (select 1 from app.staff where id = app.me() and role = any (p_roles)) then raise exception 'Your role cannot do this.' using errcode = '42501'; end if; end $$;
create function app.staff_emails(variadic p_roles text[]) returns jsonb language sql stable as $$ select coalesce(jsonb_agg(email order by email), '[]') from app.staff where role = any (p_roles) $$;
create table app.todo (id uuid primary key default gen_random_uuid(), title text not null, priority integer, source text, kind text, role text, url text, subject text, detail text, done_at timestamptz);
create unique index todo_subject_open on app.todo (subject) where done_at is null;
create table app.audit_log (id bigint generated always as identity primary key, at timestamptz not null default now(), actor text, action text not null, subject text, detail jsonb);
-- the kit's payment tables, only the columns the posting reads
create table app.payment (id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), reference text not null, kind text not null,
  status text not null, amount_cents bigint not null, captured_cents bigint not null default 0, currency text not null default 'cad', parent_id uuid references app.payment (id));
create table app.payout (id uuid primary key default gen_random_uuid(), reference text not null, party_id uuid not null, status text not null, amount_cents bigint not null, reversed_cents bigint not null default 0,
  currency text not null default 'cad', sent_at timestamptz, updated_at timestamptz not null default now());
create table app.payment_dispute (dispute_id text primary key, payment_id uuid references app.payment (id), status text not null, amount_cents bigint not null, updated_at timestamptz not null default now());
insert into app.setting values ('ledger_on', 'true'), ('ledger_statement_on', 'true'), ('ledger_card_fee_bps', '290'), ('ledger_card_fee_cents', '30');
