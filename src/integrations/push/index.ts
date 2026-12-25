import 'server-only';
import { pushSender as kitPushSender, type PushSender } from '@almash/kit/push';
import { env, isProd } from '@/lib/env';

// Phone alerts: Firebase when the service account is set; outside production a fake that accepts every alert (a
// token starting "gone-" answers gone, "refuse-" refused, so the outcomes can be tested); in production without the
// account the queue waits (the owner step says what to add). `refresh`: an alert also wakes the app, which renews its widget (REQ-120).
export const pushSender = (): PushSender | null => kitPushSender(env('FCM_SERVICE_ACCOUNT'), { name: 'Ajar', color: '#E8A33D', refresh: true }, { fake: !isProd() });
