-- The email outbox as platform.sql.tmpl made it in kit 0.1.1, with rows of that time, for the upgrade test.
create schema app;
create table app.notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  to_address      text not null,
  subject         text not null,
  html            text not null,
  body_text       text not null,
  category        text not null check (category in ('transactional', 'marketing', 'staff')),
  status          text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'suppressed')),
  attempts        integer not null default 0,
  send_after      timestamptz not null default now(),
  unsubscribe_url text,
  provider        text,
  message_id      text,
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create table app.email_suppression (
  address    text primary key check (address = lower(address)),
  reason     text not null check (reason in ('bounce', 'complaint', 'unsubscribe')),
  created_at timestamptz not null default now()
);
insert into app.email_suppression values ('gone@example.test', 'unsubscribe');
insert into app.notification_outbox (to_address, subject, html, body_text, category, status, provider, unsubscribe_url) values
  ('a@example.test', 'old marketing by SES', 'h', 't', 'marketing', 'sent', 'ses', 'https://example.test/u'),
  ('b@example.test', 'queued, no link', 'h', 't', 'marketing', 'queued', null, null),
  ('gone@example.test', 'queued marketing', 'h', 't', 'marketing', 'queued', null, 'https://example.test/u'),
  ('gone@example.test', 'queued receipt', 'h', 't', 'transactional', 'queued', null, null);
