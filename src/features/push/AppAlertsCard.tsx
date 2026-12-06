'use client';
import { AppAlertsCard as KitCard } from '@almash/kit/push/AppAlertsCard';
import { pushState, registerPush, setPushTopics, testPush, unregisterPush } from '@/server/actions/push';
import { ANDROID_CHANNEL, topicLabel } from './topics';

// Phone alerts in the store app: the kit's card (REQ-078) with Ajar's words, actions and classes.
const ACTIONS = { pushState, registerPush, setPushTopics, testPush, unregisterPush };
const C = { section: 'card', list: 'plain stack', label: 'check', hint: 'small muted', buttons: 'row', ghost: 'btn btn--ghost btn--sm ghost sm', primary: 'btn btn--primary amber', msg: 'small muted' };
export function AppAlertsCard() {
  return <KitCard appName="Ajar" intro="Get a notice the moment someone asks to rent your item, answers your request or sends a message."
    actions={ACTIONS} topicLabel={topicLabel} channel={ANDROID_CHANNEL} classes={C} />;
}
