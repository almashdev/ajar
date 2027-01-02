-- the hub's admin bridge (0078): catalogue, door calls, approvals
select test.suite('99_hub_bridge');
insert into app.staff (id, email, name, role, owner) values (test.id('staff:hubowner'), 'hubowner@example.test', 'Hana Owner', 'admin', true) on conflict (id) do nothing;

select test.ok('the catalogue lists what the hub may call', jsonb_array_length(app.hub_catalog()) > 0);
select test.eq('no money, price, message or consent writes are on the list', (select count(*) from app.hub_door_allow
  where call like '%\_do' and name ~ '(refund|payout|payment|ledger|price|rate_set|promo|charge|commission|invoice|text_send|email_send|consent|unsubscribe|setting_set|staff_active|pay_)'), 0::bigint);
select test.eq('no bulk export read is on the list', (select count(*) from app.hub_door_allow where name ~ 'export'), 0::bigint);
select test.throws('a name off the list is refused', $$select app.hub_door(test.id('staff:hubowner'), 'admin_do', 'setting_set', '{}')$$, 'portal');
select test.throws('a stranger cannot call the door', $$select app.hub_door('00000000-0000-0000-0000-00000000dead', (select call from app.hub_door_allow where call like '%\_read' limit 1), (select name from app.hub_door_allow where call like '%\_read' limit 1), '{}')$$);

-- every read on the list answers the owner, or refuses in words (a detail read without an id); never a broken name
do $$
declare r record; v_state text; v_msg text; v_bad text := '';
begin
  for r in select call, name from app.hub_door_allow where call like '%\_read' order by name loop
    begin
      perform app.hub_door(test.id('staff:hubowner'), r.call, r.name, '{}');
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      if v_state in ('42883', '42703', '42P01', '42804', '42725', 'XX000') or v_msg like 'That action is not available%' then v_bad := v_bad || r.name || ' (' || v_state || ': ' || left(v_msg, 80) || '); '; end if;
    end;
  end loop;
  perform test.eq('every catalogued read is wired', v_bad, '');
end $$;

select test.ok('every approval has the bridge shape', not exists (select 1 from jsonb_array_elements(app.internal_approvals()) a
  where not (a ? 'id' and a ? 'kind' and a ? 'title' and a ? 'url' and a ? 'raised_at' and a ? 'money' and a ? 'decide')));
select test.ok('a money approval is never decided in the hub', not exists (select 1 from jsonb_array_elements(app.internal_approvals()) a
  where (a ->> 'money')::boolean and a ->> 'decide' <> 'portal'));
select test.throws('an unknown approval is refused', $$select app.internal_approval_decide(test.id('staff:hubowner'), 'nothing:00000000-0000-0000-0000-000000000000', true, null)$$, 'not found');

-- EJAR: social posts, listings, listers and catalogue requests are decided in the hub; IDs, refunds and claims stay in the portal
insert into app.social_plan_post (month, channel, day, pillar, format, caption) values (date_trunc('month', current_date + 20)::date, 'instagram', current_date + 20, 'Hub check', 'photo', 'Rent the tools you need for the weekend.')
  on conflict (month, channel, day) do update set pillar = 'Hub check', status = 'draft';
select test.ok('a draft post waits for approval', exists (select 1 from jsonb_array_elements(app.internal_approvals()) a where a ->> 'kind' = 'social_post' and a ->> 'decide' = 'hub'));
select test.throws('a decline needs a reason', $$select app.internal_approval_decide(test.id('staff:hubowner'), 'social_post:' || (select id from app.social_plan_post where pillar = 'Hub check'), false, null)$$, 'why');
select test.eq('approving from the hub approves it', (select app.internal_approval_decide(test.id('staff:hubowner'), 'social_post:' || (select id from app.social_plan_post where pillar = 'Hub check'), true, null) ->> 'ok'), 'true');
select test.eq('the post is approved', (select status from app.social_plan_post where pillar = 'Hub check'), 'approved');
select test.ok('the decision is in the audit log as from the hub', exists (select 1 from app.audit_log where action = 'hub_approve' and detail ->> 'via' = 'hub'));
select test.throws('an ID check is decided in the portal', $$select app.internal_approval_decide(test.id('staff:hubowner'), 'id_check:' || gen_random_uuid(), true, null)$$, 'EJAR');
select test.throws('a refund is decided in the portal', $$select app.internal_approval_decide(test.id('staff:hubowner'), 'refund:' || gen_random_uuid(), true, null)$$, 'portal');
select test.eq('the server reaches the queue through app.api', jsonb_typeof(app.api('int_approvals')), 'array');

-- 0285: the shared phone number shows, and its setup step is done
select test.eq('the shared phone number is set', (select value #>> '{}' from app.setting where key = 'shared_line_e164'), '+16475753377');
select test.ok('its setup step is done', (select done_at is not null from app.owner_step where code = 'shared_line'));

-- 0285: pages the hub could not show yet
select test.eq('the hub lists the pages of 0285', (select count(*)::int from app.hub_door_allow where call like '%\_read' and name in ('audit', 'site_health', 'checkin_queue', 'data_checks', 'listings', 'search_console')), 6);
