-- 0281_alert_rows: every alert, To do and notice opens the exact row it is about (platform REQ-156). See docs/changes.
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

select pg_temp.patch_fn('app.lister_apply(uuid,text,jsonb)'::regprocedure, $o$'/staff/listers', 'lister:' $o$, $n$'/staff/listers?on=' || p_account, 'lister:' $n$);
select pg_temp.patch_fn('app.listing_submit(uuid,uuid)'::regprocedure, $o$'/staff/listings'$o$, $n$'/staff/listings?on=' || p_listing$n$);
select pg_temp.patch_fn('app.refund_event(jsonb)'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money?on=' || v_id$n$);
select pg_temp.patch_fn('app.dispute_event(jsonb)'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money?on=' || (p ->> 'dispute_id')$n$);
select pg_temp.patch_fn('app.refund_add(uuid,bigint,text,uuid,boolean)'::regprocedure, $o$'/staff/approvals', 'refund:' $o$, $n$'/staff/approvals?on=' || a.id, 'refund:' $n$);
select pg_temp.patch_fn('app.refund_add(uuid,bigint,text,uuid,boolean)'::regprocedure, $o$'/staff/approvals', 'money'
  $o$, $n$'/staff/approvals?on=' || v_first.id, 'money'
  $n$);
select pg_temp.patch_fn('app.api_refund_result(jsonb)'::regprocedure, $o$'/staff/sales'$o$, $n$'/staff/sales?on=' || a.sale_order_id$n$);
select pg_temp.patch_fn('app.dispute_opened()'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money?on=' || new.dispute_id$n$);
select pg_temp.patch_fn('app.api_privacy_ask(jsonb)'::regprocedure, $o$'/staff/privacy'$o$, $n$'/staff/privacy?on=' || r.id$n$);
select pg_temp.patch_fn('app.api_catalog_request(jsonb)'::regprocedure, $o$'/staff/catalog', 'catalog:'$o$, $n$'/staff/catalog?on=' || c.id, 'catalog:'$n$);
select pg_temp.patch_fn('app.api_fx_save(jsonb)'::regprocedure, $o$'/staff/currencies'$o$, $n$'/staff/currencies?on=' || c$n$);
select pg_temp.patch_fn('app.sale_paid()'::regprocedure, $o$'/staff/sales', 'oversold:$o$, $n$'/staff/sales?on=' || o.id, 'oversold:$n$);
select pg_temp.patch_fn('app.sale_refund(app.sale_order,text)'::regprocedure, $o$'/staff/sales'$o$, $n$'/staff/sales?on=' || o.id$n$);
select pg_temp.patch_fn('app.api_tick_market(jsonb)'::regprocedure, $o$'/staff/sales'$o$, $n$'/staff/sales?on=' || r.id$n$);
select pg_temp.patch_fn('app.api_company_save(jsonb)'::regprocedure, $o$'/staff/companies', 'company:'$o$, $n$'/staff/companies?on=' || v_id, 'company:'$n$);
select pg_temp.patch_fn('app.company_tick()'::regprocedure, $o$'/staff/companies'$o$, $n$'/staff/companies?on=' || r.id$n$);
select pg_temp.patch_fn('app.api_id_submit(jsonb)'::regprocedure, $o$'/staff/id-checks'$o$, $n$'/staff/id-checks?on=' || c.id$n$);
select pg_temp.patch_fn('app.api_lister_steps_due(jsonb)'::regprocedure, $o$'/staff/onboarding'$o$, $n$'/staff/onboarding?on=' || (n ->> 'subject')$n$);
select pg_temp.patch_fn('app.item_ask_create(jsonb)'::regprocedure, $o$'/staff/sourcing'$o$, $n$'/staff/sourcing?on=' || v.chain_id$n$);
select pg_temp.patch_fn('app.item_ask_notify(uuid)'::regprocedure, $o$'/account/leads'$o$, $n$'/account/leads?on=' || a.id$n$);
select pg_temp.patch_fn('app.item_ask_answer(jsonb)'::regprocedure, $o$'/account/leads'$o$, $n$'/account/leads?on=' || a.chain_id$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamp with time zone)'::regprocedure, $o$'/account/leads', 'chain-' |$o$, $n$'/account/leads?on=' || c.chain_id, 'chain-' |$n$);
select pg_temp.patch_fn('app.item_ask_chase(timestamp with time zone)'::regprocedure, $o$'/staff/sourcing', 'chase:' |$o$, $n$'/staff/sourcing?on=' || c.chain_id, 'chase:' |$n$);
select pg_temp.patch_fn('app.api_shop_note_create(jsonb)'::regprocedure, $o$'/staff/sourcing'$o$, $n$'/staff/sourcing?on=' || n.id$n$);
select pg_temp.patch_fn('app.api_etransfer_sent(jsonb)'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money?on=' || f.reference$n$);
select pg_temp.patch_fn('app.d_gift_card_void(jsonb)'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money' || coalesce('?on=' || (select y.id from app.payment y where y.reference = u.number order by y.created_at desc limit 1), '')$n$);
select pg_temp.patch_fn('app.push_on_payout()'::regprocedure, $o$'/account/payouts'$o$, $n$'/account/payouts?on=' || new.reference$n$);
select pg_temp.patch_fn('app.d_lead_call(jsonb)'::regprocedure, $o$'/account/leads'$o$, $n$'/account/leads?on=' || a.chain_id$n$);
select pg_temp.patch_fn('app._agent_handback(app.agent_item)'::regprocedure, $o$'/staff/agents'$o$, $n$'/staff/agents?on=' || p_item.id$n$);
select pg_temp.patch_fn('app.push_on_update()'::regprocedure, $o$'/account/updates'$o$, $n$'/account/updates?on=' || new.id$n$);
select pg_temp.patch_fn('app.biz_claim_todo(uuid,text,text)'::regprocedure, $o$'/staff/sourcing#claims'$o$, $n$'/staff/sourcing?on=' || p_claim || '#claims'$n$);
select pg_temp.patch_fn('app.biz_claim_detach(uuid,boolean)'::regprocedure, $o$'/staff/sourcing#claims'$o$, $n$'/staff/sourcing?on=' || c.id || '#claims'$n$);
select pg_temp.patch_fn('app.paid_for_nothing(text,uuid)'::regprocedure, $o$'/staff/money'$o$, $n$'/staff/money?on=' || y.id$n$);
select pg_temp.patch_fn('app.item_ask_yes()'::regprocedure, $o$'/staff/sourcing'$o$, $n$'/staff/sourcing?on=' || new.chain_id$n$);
select pg_temp.patch_fn('app.id_waiting_alert(app.id_check,boolean)'::regprocedure, $o$'/staff/id-checks'$o$, $n$'/staff/id-checks?on=' || c.id$n$);
select pg_temp.patch_fn('app._bank_todo(text,text,text)'::regprocedure, $o$'/staff/money#bank'$o$, $n$'/staff/money' || case when p_ref = 'unproven' then '' else '?on=' || p_ref end || '#bank'$n$);
select pg_temp.patch_fn('app.back_todo(text,text,text)'::regprocedure, $o$'/staff/money#taken-back'$o$, $n$'/staff/money' || coalesce('?on=' || (select b.id from app.payment_back b where b.id::text = split_part(p_subject, ':', 2) or b.reference = split_part(p_subject, ':', 2) order by b.id limit 1), '') || '#taken-back'$n$);

-- these two mark the alert read once no refund waits: they know its new address too
select pg_temp.patch_fn('app.change_credit_sync(uuid,uuid)'::regprocedure, $o$url = '/staff/approvals'$o$, $n$url like '/staff/approvals%'$n$);
select pg_temp.patch_fn('app.d_refund_decide(jsonb)'::regprocedure, $o$url = '/staff/approvals'$o$, $n$url like '/staff/approvals%'$n$);
-- a refund that failed is mended on its order
update app.todo t set url = '/staff/sales?on=' || a.sale_order_id from app.refund_ask a
 where t.done_at is null and t.url = '/staff/sales' and t.subject = 'refund:' || a.id and a.sale_order_id is not null;

-- what is still open from before: the same rule, where the To do says which row it was made for
update app.todo t set url = split_part(t.url, '#', 1) || case when t.url like '%?%' then '&' else '?' end || 'on=' || split_part(t.subject, ':', 2) || coalesce('#' || nullif(split_part(t.url, '#', 2), ''), '')
  from (values ('lister', '/staff/listers'), ('listing', '/staff/listings'), ('refund_returned', '/staff/money'), ('dispute', '/staff/money'), ('refund', '/staff/approvals'), ('privacy', '/staff/privacy'), ('catalog', '/staff/catalog'), ('fx', '/staff/currencies'), ('oversold', '/staff/sales'), ('sale-refund', '/staff/sales'), ('sale-stuck', '/staff/sales'), ('sale-return', '/staff/sales'), ('company', '/staff/companies'), ('company_invoice', '/staff/companies'), ('id', '/staff/id-checks'), ('chase', '/staff/sourcing'), ('shop-note', '/staff/sourcing'), ('etransfer', '/staff/money'), ('shop-claim-undone', '/staff/sourcing#claims'), ('paid_for_nothing', '/staff/money'), ('book', '/staff/sourcing')) v(made_for, page)
 where t.done_at is null and t.url = v.page and split_part(t.subject, ':', 1) = v.made_for and split_part(t.subject, ':', 2) not in ('', 'unproven');

update app.schema_marker set version = 281, applied_at = now();
