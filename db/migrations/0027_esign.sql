-- R2 rental terms, part 1: the kit's e-signature template as it is (kit 0.1.7 src/sql/esign.sql.tmpl, see
-- packages/kit/VENDORED_FROM). Agreement versions, sign requests by link, signatures as evidence, the document store
-- and the signed copy job. Ajar's use (the rental terms signed with each rental) is in 0028.

-- E-signature engine and document store (kit/esign, kit/storage; SHARED_TODO row 9). After platform.sql.tmpl.
-- Agreement versions, sign requests by tokenised link, signatures as evidence, signed copies made by PDF jobs, and
-- the document store. Brand neutral.
--
-- An AGREEMENT VERSION is the text people sign; a published version never changes (a change is a new version). A SIGN
-- REQUEST is one person asked to sign one exact text: the request keeps the SHA-256 of what was shown, and a signature
-- is accepted only for that same hash, so nobody signs a text other than the one on their screen. A SIGNATURE is
-- evidence (who, when, how, from where, the consent words) and is append only. The signed PDF with its certificate is
-- made afterwards by a PDF JOB, so the person who signs never waits for it and a failed render never undoes a
-- signature. Files live in object storage; app.document keeps the key and the file's SHA-256, so a copy can be checked.
-- Signatures are electronic only (typed or drawn): there is no "signed on paper" shortcut for staff.
-- The server role only reads these tables; every write goes through a function below.

create table app.agreement_version (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind ~ '^[a-z][a-z0-9_]{1,59}$'),
  version      integer not null check (version >= 1),
  title        text not null,
  body         text not null check (length(body) > 0),
  body_sha256  text not null check (body_sha256 ~ '^[0-9a-f]{64}$'),
  published_at timestamptz not null default now(),
  published_by uuid references app.staff (id),
  unique (kind, version)
);
create index agreement_version_published_by on app.agreement_version (published_by);

create table app.document (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  kind         text not null,
  subject      text not null,
  party_id     uuid,
  storage_key  text not null unique,
  sha256       text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  bytes        bigint not null check (bytes > 0),
  content_type text not null default 'application/pdf',
  filename     text
);
create index document_subject on app.document (subject, created_at desc);
create index document_party on app.document (party_id, created_at desc);
create index document_sha on app.document (sha256);

create table app.sign_request (
  id                   uuid primary key default gen_random_uuid(),
  created_at           timestamptz not null default now(),
  created_by           uuid references app.staff (id),
  token_sha256         text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  agreement_version_id uuid not null references app.agreement_version (id),
  subject              text not null,
  party_id             uuid,
  signer_name          text not null check (length(btrim(signer_name)) >= 2),
  signer_email         text,
  -- the values merged into the text for this person, and the hash of the exact content they are shown
  fields               jsonb not null default '{}'::jsonb,
  content_sha256       text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  status               text not null default 'open' check (status in ('open', 'signed', 'declined', 'expired', 'void')),
  expires_at           timestamptz not null,
  opened_at            timestamptz,
  closed_at            timestamptz,
  closed_reason        text,
  document_id          uuid references app.document (id)
);
create index sign_request_subject on app.sign_request (subject, created_at desc);
create index sign_request_version on app.sign_request (agreement_version_id);
create index sign_request_created_by on app.sign_request (created_by);
create index sign_request_document on app.sign_request (document_id);

create table app.signature (
  id              uuid primary key default gen_random_uuid(),
  sign_request_id uuid not null unique references app.sign_request (id),
  signed_at       timestamptz not null default now(),
  method          text not null check (method in ('typed', 'drawn')),
  signed_name     text not null check (length(btrim(signed_name)) >= 2),
  drawn_key       text,
  consent_text    text not null check (length(consent_text) >= 10),
  content_sha256  text not null check (content_sha256 ~ '^[0-9a-f]{64}$'),
  ip              text,
  user_agent      text,
  -- sha256 over the previous signature's evidence hash and this row's facts: a row changed or removed later breaks the chain
  previous_sha256 text,
  evidence_sha256 text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  check (method <> 'drawn' or drawn_key is not null)
);
create index signature_signed_at on app.signature (signed_at);
create function app.signature_no_change() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'A signature cannot be changed.'; end $$;
revoke all on function app.signature_no_change() from public, anon, authenticated;
create trigger signature_no_update before update or delete on app.signature for each row execute function app.signature_no_change();
create trigger signature_no_truncate before truncate on app.signature for each statement execute function app.signature_no_change();
create function app.agreement_version_no_change() returns trigger language plpgsql set search_path = '' as $$ begin raise exception 'A published agreement cannot be changed. Publish a new version.'; end $$;
revoke all on function app.agreement_version_no_change() from public, anon, authenticated;
create trigger agreement_version_no_update before update or delete on app.agreement_version for each row execute function app.agreement_version_no_change();

create table app.pdf_job (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  kind        text not null,
  ref         text not null,
  payload     jsonb not null default '{}'::jsonb,
  status      text not null default 'queued' check (status in ('queued', 'working', 'done', 'failed')),
  attempts    integer not null default 0,
  run_after   timestamptz not null default now(),
  claimed_at  timestamptz,
  done_at     timestamptz,
  document_id uuid references app.document (id),
  error       text,
  unique (kind, ref)
);
create index pdf_job_due on app.pdf_job (run_after) where status in ('queued', 'working');
create index pdf_job_document on app.pdf_job (document_id);

-- sha256 as lower-case hex, without the pgcrypto extension.
create function app.sha256_hex(p text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

-- Publish the next version of an agreement. p: kind, title, body. The same text as the current version publishes nothing.
create function app.agreement_publish(p_staff uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v app.agreement_version; v_sha text := app.sha256_hex(p ->> 'body'); v_next integer;
begin
  if not exists (select 1 from app.staff where id = p_staff and active and (owner or role = 'admin')) then raise exception 'This is for administrators.' using errcode = '42501'; end if;
  if coalesce(btrim(p ->> 'body'), '') = '' or coalesce(btrim(p ->> 'title'), '') = '' then raise exception 'An agreement needs a title and a text.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('app.agreement:' || (p ->> 'kind'), 0));
  select * into v from app.agreement_version where kind = p ->> 'kind' order by version desc limit 1;
  if found and v.body_sha256 = v_sha and v.title = p ->> 'title' then return jsonb_build_object('id', v.id, 'version', v.version, 'unchanged', true); end if;
  v_next := coalesce(v.version, 0) + 1;
  insert into app.agreement_version (kind, version, title, body, body_sha256, published_by) values (p ->> 'kind', v_next, p ->> 'title', p ->> 'body', v_sha, p_staff) returning * into v;
  insert into app.audit_log (actor, action, subject, detail) values (p_staff::text, 'agreement.publish', v.id::text, jsonb_build_object('kind', v.kind, 'version', v.version, 'sha256', v_sha));
  return jsonb_build_object('id', v.id, 'version', v.version, 'sha256', v_sha);
end $$;
create function app.agreement_current(p_kind text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('id', id, 'kind', kind, 'version', version, 'title', title, 'body', body, 'sha256', body_sha256, 'published_at', published_at)
    from app.agreement_version where kind = p_kind order by version desc limit 1 $$;

-- Ask one person to sign. p: token_sha256, kind (the current version is used) or agreement_version_id, subject,
-- party_id, signer_name, signer_email, fields, content_sha256, expires_in (default 14 days). p_staff null: the site
-- itself asks (terms at checkout). An open request of the same subject, kind and signer is voided: one live link.
create function app.sign_request_create(p_staff uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_version uuid := (p ->> 'agreement_version_id')::uuid; v_id uuid; v_kind text;
begin
  if p_staff is not null and not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  if v_version is null then select id into v_version from app.agreement_version where kind = p ->> 'kind' order by version desc limit 1; end if;
  select kind into v_kind from app.agreement_version where id = v_version;
  if v_kind is null then raise exception 'There is no such agreement.' using errcode = 'P0002'; end if;
  update app.sign_request q set status = 'void', closed_at = now(), closed_reason = 'replaced'
    from app.agreement_version a
   where a.id = q.agreement_version_id and a.kind = v_kind and q.subject = p ->> 'subject' and q.status = 'open'
     and lower(q.signer_name) = lower(btrim(p ->> 'signer_name')) and q.signer_email is not distinct from nullif(lower(p ->> 'signer_email'), '');
  insert into app.sign_request (created_by, token_sha256, agreement_version_id, subject, party_id, signer_name, signer_email, fields, content_sha256, expires_at)
  values (p_staff, p ->> 'token_sha256', v_version, p ->> 'subject', (p ->> 'party_id')::uuid, btrim(p ->> 'signer_name'), nullif(lower(p ->> 'signer_email'), ''), coalesce(p -> 'fields', '{}'::jsonb),
          p ->> 'content_sha256', now() + coalesce(p ->> 'expires_in', '14 days')::interval)
  returning id into v_id;
  return v_id;
end $$;
-- What the sign page shows for a token (null: no such link). An open request past its time reads as expired.
create function app.sign_request_facts(p_token_sha256 text) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.sign_request; a app.agreement_version;
begin
  update app.sign_request set status = 'expired', closed_at = now() where token_sha256 = p_token_sha256 and status = 'open' and expires_at <= now();
  update app.sign_request set opened_at = now() where token_sha256 = p_token_sha256 and opened_at is null and status = 'open';
  select * into q from app.sign_request where token_sha256 = p_token_sha256;
  if not found then return null; end if;
  select * into a from app.agreement_version where id = q.agreement_version_id;
  return jsonb_build_object('id', q.id, 'status', q.status, 'subject', q.subject, 'party_id', q.party_id, 'signer_name', q.signer_name, 'signer_email', q.signer_email, 'fields', q.fields,
    'content_sha256', q.content_sha256, 'expires_at', q.expires_at, 'document_id', q.document_id,
    'agreement', jsonb_build_object('id', a.id, 'kind', a.kind, 'version', a.version, 'title', a.title, 'body', a.body, 'sha256', a.body_sha256));
end $$;
-- The signature. p: method (typed|drawn), signed_name, drawn_key, consent (true), consent_text, content_sha256 (of what
-- the page showed), ip, user_agent. Refused unless the request is open, the hash is the request's own, the person
-- consented, and the name typed is the signer's. Queues the signed copy. Returns {signature_id, evidence_sha256}.
create function app.sign_complete(p_token_sha256 text, p jsonb) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare q app.sign_request; s app.signature; v_prev text; v_name text := btrim(coalesce(p ->> 'signed_name', '')); v_at timestamptz := clock_timestamp(); v_ev text;
  v_norm constant text := '[^a-z0-9]+';
begin
  select * into q from app.sign_request where token_sha256 = p_token_sha256 for update;
  if not found then raise exception 'This link is not valid.' using errcode = 'P0002'; end if;
  if q.status = 'signed' then
    select * into s from app.signature where sign_request_id = q.id;
    return jsonb_build_object('signature_id', s.id, 'evidence_sha256', s.evidence_sha256, 'repeat', true);
  end if;
  if q.status <> 'open' or q.expires_at <= now() then raise exception 'This link is not open any more. Ask us for a new one.' using errcode = '22023'; end if;
  if coalesce(p ->> 'method', '') not in ('typed', 'drawn') then raise exception 'Sign by typing your name or drawing your signature.' using errcode = '22023'; end if;
  if p ->> 'method' = 'drawn' and coalesce(p ->> 'drawn_key', '') = '' then raise exception 'Draw your signature to continue.' using errcode = '22023'; end if;
  if coalesce((p ->> 'consent')::boolean, false) is not true or length(coalesce(p ->> 'consent_text', '')) < 10 then raise exception 'Tick the box to agree to sign electronically.' using errcode = '22023'; end if;
  if p ->> 'content_sha256' is distinct from q.content_sha256 then raise exception 'This document has changed. Reload the page and read it again before you sign.' using errcode = '40001'; end if;
  if regexp_replace(lower(v_name), v_norm, '', 'g') = '' or regexp_replace(lower(v_name), v_norm, '', 'g') <> regexp_replace(lower(q.signer_name), v_norm, '', 'g') then
    raise exception 'Type your full name as it appears on the document: %.', q.signer_name using errcode = '22023';
  end if;
  -- the chain: one signature at a time, each carrying the hash of the one before
  perform pg_advisory_xact_lock(hashtextextended('app.signature', 0));
  select evidence_sha256 into v_prev from app.signature order by signed_at desc, id desc limit 1;
  v_ev := app.sha256_hex(concat_ws('|', coalesce(v_prev, ''), q.id, q.content_sha256, p ->> 'method', v_name, to_char(v_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), coalesce(p ->> 'ip', ''), coalesce(p ->> 'user_agent', ''), p ->> 'consent_text'));
  insert into app.signature (sign_request_id, signed_at, method, signed_name, drawn_key, consent_text, content_sha256, ip, user_agent, previous_sha256, evidence_sha256)
  values (q.id, v_at, p ->> 'method', v_name, p ->> 'drawn_key', p ->> 'consent_text', q.content_sha256, left(p ->> 'ip', 64), left(p ->> 'user_agent', 400), v_prev, v_ev)
  returning * into s;
  update app.sign_request set status = 'signed', closed_at = v_at where id = q.id;
  insert into app.pdf_job (kind, ref, payload) values ('signed_copy', q.id::text, jsonb_build_object('sign_request_id', q.id)) on conflict (kind, ref) do nothing;
  insert into app.audit_log (actor, action, subject, detail) values (coalesce(q.party_id::text, 'signer'), 'esign.signed', q.id::text, jsonb_build_object('subject', q.subject, 'evidence_sha256', v_ev));
  return jsonb_build_object('signature_id', s.id, 'evidence_sha256', v_ev);
end $$;
-- The signer declines (p_staff null), or staff void the request. A signed request cannot be undone.
create function app.sign_request_close(p_staff uuid, p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = app, pg_temp as $$
begin
  if p_staff is not null and not exists (select 1 from app.staff where id = p_staff and active) then raise exception 'You do not have access.' using errcode = '42501'; end if;
  update app.sign_request set status = case when p_staff is null then 'declined' else 'void' end, closed_at = now(), closed_reason = left(p_reason, 300) where id = p_id and status = 'open';
  if not found then raise exception 'This request is not open any more.' using errcode = '22023'; end if;
end $$;
-- Everything the signed copy and its certificate are made from (the PDF job reads it).
create function app.sign_certificate(p_request uuid) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('request_id', q.id, 'subject', q.subject, 'status', q.status, 'signer_name', q.signer_name, 'signer_email', q.signer_email, 'fields', q.fields,
      'content_sha256', q.content_sha256, 'opened_at', q.opened_at, 'created_at', q.created_at,
      'agreement', jsonb_build_object('kind', a.kind, 'version', a.version, 'title', a.title, 'body', a.body, 'sha256', a.body_sha256),
      'signature', case when s.id is null then null else jsonb_build_object('id', s.id, 'signed_at', s.signed_at, 'method', s.method, 'signed_name', s.signed_name, 'drawn_key', s.drawn_key,
        'consent_text', s.consent_text, 'ip', s.ip, 'user_agent', s.user_agent, 'previous_sha256', s.previous_sha256, 'evidence_sha256', s.evidence_sha256) end)
    from app.sign_request q join app.agreement_version a on a.id = q.agreement_version_id left join app.signature s on s.sign_request_id = q.id
   where q.id = p_request $$;
-- Walk the chain: the first signature whose evidence hash does not follow from the one before it (null: the chain holds).
create function app.signature_chain_check() returns uuid
language plpgsql stable security definer set search_path = app, pg_temp as $$
declare s record; v_prev text := null;
begin
  for s in select g.*, q.content_sha256 as q_sha from app.signature g join app.sign_request q on q.id = g.sign_request_id order by g.signed_at, g.id loop
    if s.previous_sha256 is distinct from v_prev or s.evidence_sha256 <> app.sha256_hex(concat_ws('|', coalesce(v_prev, ''), s.sign_request_id, s.content_sha256, s.method, s.signed_name,
        to_char(s.signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), coalesce(s.ip, ''), coalesce(s.user_agent, ''), s.consent_text)) then return s.id; end if;
    v_prev := s.evidence_sha256;
  end loop;
  return null;
end $$;

-- ---- documents
-- p: kind, subject, party_id, storage_key, sha256, bytes, content_type, filename, sign_request_id (the signed copy of
-- that request). The same storage key again returns the same document.
create function app.document_add(p jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid;
begin
  insert into app.document (kind, subject, party_id, storage_key, sha256, bytes, content_type, filename)
  values (p ->> 'kind', p ->> 'subject', (p ->> 'party_id')::uuid, p ->> 'storage_key', p ->> 'sha256', (p ->> 'bytes')::bigint, coalesce(p ->> 'content_type', 'application/pdf'), p ->> 'filename')
  on conflict (storage_key) do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from app.document where storage_key = p ->> 'storage_key' and sha256 = p ->> 'sha256';
    if v_id is null then raise exception 'Another file is already stored under that key.' using errcode = '23505'; end if;
  end if;
  if (p ->> 'sign_request_id') is not null then update app.sign_request set document_id = v_id where id = (p ->> 'sign_request_id')::uuid and document_id is null; end if;
  return v_id;
end $$;
-- Is this the SHA-256 of a file we filed? (A public "verify a document" page.) Says what it is, never who it is about.
create function app.document_verify(p_sha256 text) returns jsonb
language sql stable security definer set search_path = app, pg_temp as $$
  select jsonb_build_object('known', true, 'kind', d.kind, 'filed_at', d.created_at, 'signed', exists (select 1 from app.sign_request q where q.document_id = d.id and q.status = 'signed'))
    from app.document d where d.sha256 = lower(p_sha256) order by d.created_at limit 1 $$;

-- ---- PDF jobs
create function app.pdf_job_enqueue(p_kind text, p_ref text, p_payload jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_id uuid;
begin
  insert into app.pdf_job (kind, ref, payload) values (p_kind, p_ref, coalesce(p_payload, '{}'::jsonb)) on conflict (kind, ref) do nothing returning id into v_id;
  if v_id is null then select id into v_id from app.pdf_job where kind = p_kind and ref = p_ref; end if;
  return v_id;
end $$;
-- Claim due jobs. A job claimed more than 10 minutes ago (a run that died) is claimed again.
create function app.pdf_job_claim(p_limit integer default 5) returns jsonb
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_out jsonb;
begin
  with due as (
    select id from app.pdf_job
     where (status = 'queued' and run_after <= now()) or (status = 'working' and claimed_at < now() - interval '10 minutes')
     order by run_after limit greatest(1, least(coalesce(p_limit, 5), 50)) for update skip locked
  ), c as (
    update app.pdf_job j set status = 'working', claimed_at = now(), attempts = j.attempts + 1 from due where j.id = due.id returning j.id, j.kind, j.ref, j.payload, j.attempts
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'ref', ref, 'payload', payload, 'attempts', attempts)), '[]'::jsonb) into v_out from c;
  return v_out;
end $$;
create function app.pdf_job_done(p_id uuid, p_document uuid default null) returns void
language sql security definer set search_path = app, pg_temp as $$
  update app.pdf_job set status = 'done', done_at = now(), document_id = p_document, error = null where id = p_id and status = 'working' $$;
-- Retries after 1, 2, 5, 15 and 60 minutes; then failed (an alert for staff: the signature itself is safe).
create function app.pdf_job_failed(p_id uuid, p_error text) returns text
language plpgsql security definer set search_path = app, pg_temp as $$
declare v_status text;
begin
  update app.pdf_job set status = case when attempts >= 6 then 'failed' else 'queued' end, error = left(p_error, 300), claimed_at = null,
      run_after = now() + ((array[1, 2, 5, 15, 60, 60])[least(attempts, 6)] || ' minutes')::interval
    where id = p_id and status = 'working' returning status into v_status;
  return v_status;
end $$;

do $$
declare t text; f regprocedure;
begin
  foreach t in array array['agreement_version', 'document', 'sign_request', 'signature', 'pdf_job'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on app.%I to service_role', t);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prorettype <> 'trigger'::regtype and p.proname = any (array['sha256_hex', 'agreement_publish', 'agreement_current', 'sign_request_create', 'sign_request_facts', 'sign_complete',
              'sign_request_close', 'sign_certificate', 'signature_chain_check', 'document_add', 'document_verify', 'pdf_job_enqueue', 'pdf_job_claim', 'pdf_job_done', 'pdf_job_failed']) loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

update app.schema_marker set version = 27, applied_at = now();
