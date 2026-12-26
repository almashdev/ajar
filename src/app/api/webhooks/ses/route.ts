import { isSnsUrl, sesEvents, verifySns } from '@almash/kit/src/email/sns.ts';
import { api } from '@/lib/db/repo';
import { env } from '@/lib/env';

// Bounces and complaints from Amazon SES, sent by its SNS topic. The signature is checked on the raw body and only our own topic
// is heard; anything else is refused. An address that bounced for good or complained gets no more email, and shop invitations
// stop by themselves (app.invite_watch). The topic is SES_EVENTS_TOPIC_ARN, or the one
// the server shares with every business (SES_SNS_TOPIC_ARN). Without either the route is off, and so are the invitations.
export const dynamic = 'force-dynamic';
export async function POST(req: Request) {
  const topicArn = env('SES_EVENTS_TOPIC_ARN') ?? env('SES_SNS_TOPIC_ARN');
  if (!topicArn) return Response.json({ error: 'not configured' }, { status: 503 });
  const raw = await req.text();
  const v = raw.length < 300_000 ? await verifySns(raw, { topicArn }) : null;
  if (!v?.ok) return Response.json({ error: 'refused' }, { status: 403 });
  const m = v.message;
  if (m.Type === 'SubscriptionConfirmation') {
    if (!isSnsUrl(m.SubscribeURL)) return Response.json({ error: 'refused' }, { status: 403 });
    if (!(await fetch(m.SubscribeURL, { redirect: 'error', signal: AbortSignal.timeout(8000) })).ok) return Response.json({ error: 'not confirmed' }, { status: 502 });
    await api('mail_event', { connected: true });
  } else if (m.Type === 'Notification') await api('mail_event', { connected: true, events: sesEvents(m.Message).map(({ kind, email }) => ({ kind, email })) });
  return Response.json({ ok: true });
}
