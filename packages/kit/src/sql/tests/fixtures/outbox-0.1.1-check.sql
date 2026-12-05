-- After the upgrade: any failed expectation stops the run (ON_ERROR_STOP).
do $$
begin
  assert (select status from app.notification_outbox where subject = 'old marketing by SES') = 'sent', 'history is kept';
  assert (select status from app.notification_outbox where subject = 'queued, no link') = 'failed', 'marketing with no unsubscribe link is failed';
  assert (select status from app.notification_outbox where subject = 'queued marketing') = 'suppressed', 'queued marketing to an unsubscribed address is suppressed';
  assert (select status from app.notification_outbox where subject = 'queued receipt') = 'queued', 'a receipt to an unsubscribed address still goes';
  insert into app.notification_outbox (to_address, subject, html, body_text, category) values ('c@example.test', 'new category', 'h', 't', 'booking');
  begin
    insert into app.notification_outbox (to_address, subject, html, body_text, category, provider, unsubscribe_url) values ('c@example.test', 'x', 'h', 't', 'marketing', 'ses', 'u');
    raise exception 'marketing by SES was accepted';
  exception when check_violation then null; end;
  begin
    insert into app.notification_outbox (to_address, subject, html, body_text, category) values ('c@example.test', 'x', 'h', 't', 'digest');
    raise exception 'an unknown category was accepted';
  exception when check_violation then null; end;
end $$;
