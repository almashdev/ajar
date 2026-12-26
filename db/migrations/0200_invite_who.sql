-- 0200 REQ-105: who a shop invitation may go to, after the check against Canada's anti-spam and privacy law. The switch stays off.
-- The law lets us write first only to an address the business itself published, about its own business, with no note against it,
-- and we must be able to prove that. Two more limits are our own, on the safe side: a shared mailbox only (info@, rentals@, the
-- shop's own name), never a person's, and no invitation to Quebec before there is one in French.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- a mailbox of the business, not of a person: a word for the desk, or the name of its own website
create function app.is_shared_mailbox(p text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce(split_part(lower(p), '@', 1) ~ '^(info|information|contact|contactus|hello|hi|office|shop|store|desk|frontdesk|reception|admin|team|support|help|service|services|customerservice|sales|order|orders|rent|rental|rentals|hire|booking|bookings|book|reservation|reservations|events|event|party|quotes?|inquiry|inquiries|enquiry|enquiries|general|mail|email|tools?|tents?|bikes?|boats?|canoes?|paddles?|kayaks?|skis?|costumes?|equipment)([^a-z]|$)'
    or split_part(lower(p), '@', 1) = split_part(split_part(lower(p), '@', 2), '.', 1), false) $$;
-- an address at the shop's own website, so not a private mailbox somewhere else
create function app.is_own_domain(p_email text, p_website text) returns boolean language sql immutable set search_path = app, pg_temp as $$
  select coalesce('.' || h.host like '%.' || h.dom or '.' || h.dom like '%.' || h.host, false)
    from (select regexp_replace(app.biz_claim_host(p_website), '^www\.', '') as host, split_part(lower(p_email), '@', 2) as dom) h $$;
revoke all on function app.is_shared_mailbox(text), app.is_own_domain(text, text) from public, anon, authenticated;

select pg_temp.patch_fn('app.invite_block(app.source_claim_mail)'::regprocedure, $o$    when m.no_solicit is null and b.site_state is distinct from 'ok' then 'the page was not read for a note'$o$, $n$    when m.no_solicit is null and b.site_state is distinct from 'ok' then 'the page was not read for a note'
    when m.page_sure is distinct from lower(m.to_email) then 'the page may show the address of somebody else'
    when not app.is_own_domain(m.to_email, b.website) then 'not an address at the shop''s own website'
    when not app.is_shared_mailbox(m.to_email) then 'the address may be one person''s'
    when b.site_read_at < now() - interval '60 days' then 'the page was read more than 60 days ago'
    when exists (select 1 from app.place q where q.id = b.place_id and q.region = 'QC') then 'Quebec: the invitation is not in French yet'$n$);

-- the proof the law asks the sender for: what the page showed, where and when, kept as it was on the day we wrote
alter table app.source_claim_mail add column proof jsonb;
comment on column app.source_claim_mail.proof is 'Why this address could be written to: the page, the address on it, the day it was read, no note against email. Written once, when the invitation is queued.';
select pg_temp.patch_fn('app.source_claim_release(jsonb)'::regprocedure, $o$set status = 'queued', released_at = now(), invited_at = now() where business_id = m.business_id;$o$, $n$set status = 'queued', released_at = now(), invited_at = now(),
      proof = (select jsonb_build_object('address', s.to_email, 'page', s.found_url, 'read_at', b.site_read_at, 'note_against_email', false, 'why', 'The shop shows this address on its own website for enquiries, and the invitation is about its own rentals.') from app.source_claim_mail s join app.source_business b on b.id = s.business_id where s.business_id = m.business_id)
      where business_id = m.business_id;$n$);

update app.setting set label = 'Rental businesses: send the free account emails (the legal check is done, docs/changes/0200; an Admin decides)' where key = 'sourced_claim_email_on';

-- a careful start: 10 a day, and no more until an Admin has looked at the bounces, complaints and removals and raises it
update app.setting set value = '10', updated_at = now() where key in ('invite_daily_cap', 'invite_warm_start');

-- counts only, for the log of the deploy
do $$ declare c jsonb := app.invite_counts(); begin raise notice 'invitations: % ready, % held, % listed shops show no email; why held: %', c ->> 'ready', c ->> 'held', c ->> 'no_email', c -> 'why'; end $$;

update app.schema_marker set version = 200, applied_at = now();
