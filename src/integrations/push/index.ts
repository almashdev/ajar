import 'server-only';
import { parseFcmAccount, sendFcm, type FcmDue, type FcmOutcome } from '@almash/kit/push';
import { env, isProd } from '@/lib/env';

// Phone alerts: Firebase when the service account is set; outside production a fake that accepts every alert (a
// token starting "gone-" answers gone, "refuse-" refused, so the outcomes can be tested); in production without the
// account the queue waits (the owner step says what to add).
export interface PushSender { name: 'fcm' | 'fake'; send(d: FcmDue): Promise<FcmOutcome> }
export function pushSender(): PushSender | null {
  const acc = parseFcmAccount(env('FCM_SERVICE_ACCOUNT'));
  if (acc) return { name: 'fcm', send: (d) => sendFcm(d, acc, { name: 'Ajar', color: '#E8A33D' }) };
  if (isProd()) return null;
  return { name: 'fake', send: async (d) => (d.token.startsWith('gone-') ? { outcome: 'gone' } : d.token.startsWith('refuse-') ? { outcome: 'refused', error: '400 INVALID_ARGUMENT' } : { outcome: 'sent' }) };
}
