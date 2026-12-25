-- 0171 platform REQ-122: the questions on listings have a place for staff. Trust and Safety and Admin take one off the page that
-- breaks the rules, on the Reviews page; Support reads them. A question staff took off stays off: the lister cannot answer it back.
-- Test: db/tests/99_zzzzzzzzzzz_questions_desk.sql.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
alter table app.listing_question add column staff_hidden boolean not null default false;
create index listing_question_new on app.listing_question (created_at desc);
select pg_temp.patch_fn('app.api_question_answer(jsonb)'::regprocedure, $o$  if p ->> 'action' = 'hide' then$o$,
  $n$  if q.staff_hidden then raise exception 'Our team took this question off the page.' using errcode = 'P0001'; end if;
  if p ->> 'action' = 'hide' then$n$);

create function app.d_questions(p jsonb) returns jsonb language sql stable security definer set search_path = app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'body', q.body, 'answer', q.answer, 'status', q.status, 'staff_hidden', q.staff_hidden, 'at', q.created_at, 'title', l.title, 'slug', case when l.status = 'published' then l.slug end, 'asker', a.name, 'lister', o.name) order by q.created_at desc), '[]'::jsonb)
  from (select * from app.listing_question order by created_at desc limit 200) q join app.listing l on l.id = q.listing_id join app.account a on a.id = q.asker_id join app.account o on o.id = l.account_id $$;
create function app.d_question_hide(p jsonb) returns jsonb language plpgsql security definer set search_path = app, pg_temp as $$
declare v_hide boolean := coalesce((p ->> 'hide')::boolean, true);
begin
  perform app.need_role('admin', 'trust_safety');
  -- shown again only when staff took it off: what the lister took away is the lister's choice
  update app.listing_question set staff_hidden = v_hide, status = case when v_hide then 'hidden' when answer is not null then 'answered' else 'open' end
   where id = app.uuid_of(p, 'id') and (staff_hidden or (v_hide and status <> 'hidden'));
  if not found then raise exception 'That question was not found.' using errcode = 'P0001'; end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function app.d_questions(jsonb), app.d_question_hide(jsonb) from public, anon, authenticated;
insert into app.door_allow (call, name) values ('staff_read', 'questions'), ('staff_do', 'question_hide');
insert into app.door_role (name, roles) values ('questions', '{support,trust_safety}');
insert into app.door_area (name, area) values ('questions', 'listings'), ('question_hide', 'listings');
update app.schema_marker set version = 171, applied_at = now();
