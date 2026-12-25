-- 0153 (almash REQ-120): every notice to a member has a decided phone alert. Until now ten events reached the phone and the other
-- emails did not. Each notice code now names its alert topic, or the reason it has none. The alert is raised where the update on the
-- account page is written (app.api_notify), so the phone, the page and the email say the same thing and a tap opens the same page.
-- db/tests/99_zzzzz_alert_map.sql fails when an email is added without a line here.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception 'the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

create table app.push_code (
  code   text primary key check (code ~ '^[a-z][a-z0-9_]+$'),
  topic  text,
  urgent boolean not null default false,
  why    text check (length(why) between 5 and 120),
  check ((topic is null) = (why is not null))
);
-- by hand, not with app.posture: that also grants every function in the schema back to the server role
alter table app.push_code enable row level security;
revoke all on app.push_code from public, anon, authenticated, service_role;

create or replace function app.push_topics_all(p_staff boolean) returns text[] language sql immutable as $$
  select case when p_staff then array['requests', 'leads', 'alerts', 'visitors'] else array['requests', 'offers', 'bookings', 'reminders', 'messages', 'payouts', 'money', 'listings', 'account', 'news'] end $$;
-- a member who chose topics before keeps that choice and gets the four new ones
update app.push_pref set topics = topics || array['money', 'listings', 'account', 'news'] where who like 'a:%' and not topics && array['money', 'listings', 'account', 'news'];
update app.push_device set topics = topics || array['money', 'listings', 'account', 'news'] where account_id is not null and topics is not null and not topics && array['money', 'listings', 'account', 'news'];
-- the new topics follow the member's own choice for that kind of notice, quiet hours included
select pg_temp.patch_fn('app.notify_type_of(text)'::regprocedure, $o$when p_code ~ '^listing_' then$o$, $n$when p_code ~ '^listing_|^push_listings$' then$n$);
select pg_temp.patch_fn('app.notify_type_of(text)'::regprocedure, $o$'saved_|reward|$o$, $n$'^push_news$|saved_|reward|$n$);
select pg_temp.patch_fn('app.notify_type_of(text)'::regprocedure, $o$'pickup_soon|$o$, $n$'^push_reminders$|pickup_soon|$n$);
select pg_temp.patch_fn('app.notify_type_of(text)'::regprocedure, $o$'receipt|refund|$o$, $n$'^push_money$|receipt|refund|$n$);

insert into app.push_code (code, topic, urgent, why) values
  ('account_created', null, false, 'sent while they sign up'),
  ('account_password_reset', null, false, 'a link for the inbox only'),
  ('account_security_notice', 'account', true, null),
  ('account_fix_details', 'account', false, null),
  ('account_sign_in_link', null, false, 'a link for the inbox only'),
  ('lister_welcome', 'listings', false, null),
  ('lister_approved', 'listings', false, null),
  ('listing_published', 'listings', false, null),
  ('listing_in_review', 'listings', false, null),
  ('listing_not_approved', 'listings', false, null),
  ('rent_request_received', null, false, 'the answer to what they just did in the app'),
  ('lister_rent_request_new', null, false, 'its own alert, raised by the change itself'),
  ('lister_request_reply', null, false, 'its own alert, raised by the change itself'),
  ('renter_request_needs_info', null, false, 'its own alert, raised by the change itself'),
  ('rent_request_accepted', null, false, 'its own alert, raised by the change itself'),
  ('rent_request_declined', null, false, 'its own alert, raised by the change itself'),
  ('rent_request_confirmed', null, false, 'its own alert, raised by the change itself'),
  ('game_code', null, false, 'a code shown on the page'),
  ('account_deletion_received', null, false, 'the answer to what they just did in the app'),
  ('lister_booking_new', 'bookings', false, null),
  ('lister_low_units', 'listings', false, null),
  ('customer_chat_reply', 'messages', false, null),
  ('renter_request_message', null, false, 'its own alert, raised by the change itself'),
  ('rent_offer_ready', null, false, 'its own alert, raised by the change itself'),
  ('rent_offer_accepted', 'requests', false, null),
  ('rent_offer_declined', 'requests', false, null),
  ('rent_offer_expired', 'offers', false, null),
  ('renter_review_request', 'news', false, null),
  ('lister_review_received', 'listings', false, null),
  ('lister_rental_completed', 'bookings', false, null),
  ('rental_pickup_soon', null, false, 'its own alert, raised by the change itself'),
  ('rental_return_due', null, false, 'its own alert, raised by the change itself'),
  ('renter_payment_receipt', null, false, 'paid on the screen a moment ago'),
  ('lister_booking_confirmed', null, false, 'its own alert, raised by the change itself'),
  ('renter_deposit_declined', 'money', true, null),
  ('renter_deposit_released', 'money', false, null),
  ('lister_payout_sent', null, false, 'its own alert, raised by the change itself'),
  ('renter_agreement_signed', 'bookings', false, null),
  ('renter_booked_by_team', 'bookings', false, null),
  ('lister_booked_by_team', 'bookings', false, null),
  ('renter_booking_cancelled', 'bookings', false, null),
  ('renter_booking_cancelled_by_us', 'bookings', true, null),
  ('lister_booking_cancelled', null, false, 'its own alert, raised by the change itself'),
  ('renter_refund_issued', 'money', false, null),
  ('renter_balance_overdue', 'money', false, null),
  ('renter_payment_failed', 'money', true, null),
  ('lister_ad_topup_receipt', null, false, 'paid on the screen a moment ago'),
  ('lister_featured_receipt', null, false, 'paid on the screen a moment ago'),
  ('gift_card_receipt', null, false, 'paid on the screen a moment ago'),
  ('gift_card_received', 'news', false, null),
  ('lister_feature_ended', 'listings', false, null),
  ('lister_promo_stopped', 'listings', false, null),
  ('lister_plan_receipt', null, false, 'paid on the screen a moment ago'),
  ('lister_plan_renewed', 'listings', false, null),
  ('lister_plan_payment_failed', 'money', false, null),
  ('lister_plan_ended', 'listings', false, null),
  ('lister_store_domain_ready', 'listings', false, null),
  ('account_privacy_received', null, false, 'the answer to what they just did in the app'),
  ('account_privacy_export_ready', 'account', false, null),
  ('account_privacy_deleted', 'account', false, null),
  ('account_privacy_declined', 'account', false, null),
  ('renter_saved_price_drop', 'news', false, null),
  ('renter_saved_back', 'news', false, null),
  ('rental_handover_done', 'bookings', false, null),
  ('renter_damage_found', 'money', false, null),
  ('lister_claim_decided', 'money', false, null),
  ('renter_claim_closed', 'money', false, null),
  ('renter_extra_charge', 'money', false, null),
  ('renter_late_return_first', 'reminders', true, null),
  ('renter_late_return_final', 'reminders', true, null),
  ('lister_late_return', 'reminders', true, null),
  ('lister_review_renter', 'listings', false, null),
  ('lister_catalog_decided', 'listings', false, null),
  ('renter_rfq_sent', null, false, 'the answer to what they just did in the app'),
  ('lister_rfq_new', 'requests', false, null),
  ('renter_rfq_reply', 'offers', false, null),
  ('lister_rfq_accepted', 'requests', false, null),
  ('lister_rfq_closed', 'requests', false, null),
  ('renter_rfq_expired', 'offers', false, null),
  ('renter_wanted_saved', null, false, 'the answer to what they just did in the app'),
  ('renter_wanted_match', 'offers', false, null),
  ('lister_price_rule_team', 'listings', false, null),
  ('lister_in_collection', 'listings', false, null),
  ('renter_wallet_credit', 'money', false, null),
  ('renter_instalment_soon', 'money', false, null),
  ('renter_instalment_paid', 'money', false, null),
  ('renter_instalment_failed', 'money', true, null),
  ('renter_booked_pay_pickup', 'bookings', false, null),
  ('lister_booked_pay_pickup', 'bookings', false, null),
  ('renter_cash_receipt', 'money', false, null),
  ('lister_cash_fee', 'money', false, null),
  ('lister_currency_set', null, false, 'the answer to what they just did in the app'),
  ('lister_tip_received', 'money', false, null),
  ('lister_ical_failed', 'listings', false, null),
  ('renter_rental_shipped', 'bookings', false, null),
  ('buyer_sale_paid', null, false, 'paid on the screen a moment ago'),
  ('lister_sale_new', 'bookings', false, null),
  ('buyer_sale_handed', 'bookings', false, null),
  ('lister_sale_return_asked', 'bookings', false, null),
  ('buyer_sale_return_asked', 'bookings', false, null),
  ('buyer_sale_returned', 'bookings', false, null),
  ('buyer_sale_refunded', 'money', false, null),
  ('buyer_sale_cancelled', 'bookings', false, null),
  ('lister_sale_cancelled', 'bookings', false, null),
  ('lister_sale_handover_due', 'reminders', false, null),
  ('buyer_sale_may_cancel', 'bookings', false, null),
  ('lister_sale_final', 'bookings', false, null),
  ('lister_sale_message', 'messages', false, null),
  ('buyer_sale_message', 'messages', false, null),
  ('renter_cart_paid', null, false, 'paid on the screen a moment ago'),
  ('company_invite', 'account', false, null),
  ('company_approved', 'account', false, null),
  ('company_rental_booked', 'bookings', false, null),
  ('lister_booked_company', 'bookings', false, null),
  ('company_invoice_issued', 'money', false, null),
  ('company_invoice_soon', 'money', false, null),
  ('company_invoice_overdue', 'money', false, null),
  ('company_on_hold', 'money', false, null),
  ('company_invoice_paid', 'money', false, null),
  ('id_check_approved', 'account', false, null),
  ('id_check_rejected', 'account', true, null),
  ('renter_charge_approved', 'money', false, null),
  ('lister_charge_collected', 'money', false, null),
  ('lister_extension_asked', 'requests', true, null),
  ('lister_extension_booked', 'bookings', false, null),
  ('renter_extension_confirmed', 'bookings', false, null),
  ('renter_extension_declined', 'offers', false, null),
  ('renter_extension_failed', 'money', true, null),
  ('account_digest', null, false, 'the summary of what alerts already said'),
  ('account_birthday_credit', 'news', false, null),
  ('renter_checkin_due', 'reminders', false, null),
  ('renter_checkin_followup', 'reminders', false, null),
  ('renter_checkin_booked', null, false, 'the answer to what they just did in the app'),
  ('lister_checkin_booked', 'reminders', false, null),
  ('lister_checkin_today', 'reminders', true, null),
  ('lister_step_your_turn', 'requests', false, null),
  ('lister_step_nudge', 'requests', false, null),
  ('lister_lead_new', null, false, 'its own alert, raised by the change itself'),
  ('renter_request_passed', 'offers', false, null),
  ('renter_lead_answered', null, false, 'its own alert, raised by the change itself'),
  ('renter_lead_offer', null, false, 'its own alert, raised by the change itself'),
  ('renter_price_question', null, false, 'its own alert, raised by the change itself'),
  ('lister_request_taken', null, false, 'its own alert, raised by the change itself'),
  ('renter_none_left', 'offers', false, null),
  ('rental_team_message', 'messages', false, null),
  ('customer_lead_reply', null, false, 'It answers a person who wrote to us and may have no account; the email is the answer.'),
  ('lister_offer_decided', 'requests', false, null);

create function app.push_on_update() returns trigger language plpgsql security definer set search_path = app, pg_temp as $$
declare k app.push_code;
begin
  select * into k from app.push_code where code = new.code and topic is not null;
  if not found or not (app.notify_plan(new.account_id, new.code) ->> 'push')::boolean then return new; end if;
  perform app.push_notify(new.account_id, null, k.topic, new.title, new.body, coalesce(new.url, '/account/updates'), new.code, k.urgent);
  return new;
end $$;
-- an instant booking has nothing to answer: the lister hears "new booking" from the map, not "new rent request, answer it"
select pg_temp.patch_fn('app.push_on_request()'::regprocedure, $o$if tg_op = 'INSERT' then$o$, $n$if tg_op = 'INSERT' and new.status <> 'new' then return new;
  elsif tg_op = 'INSERT' then$n$);
create trigger account_update_push after insert on app.account_update for each row execute function app.push_on_update();
revoke all on function app.push_on_update() from public, anon, authenticated, service_role;
update app.schema_marker set version = 153, applied_at = now();
