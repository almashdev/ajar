import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { addPushToStartTokenListener } from 'expo-widgets';
import { report } from '@almash/kit/native-app/problem';
import { createGlance, type GlanceAnswer, type HomeWidget, type LiveFactory } from '@almash/kit/native-app/glance';
import { widgetPictures } from '@almash/kit/native-app/glance-pictures';
import { fcmToken } from './push';
import { changesGlance } from './quick';
import { onAct, platform, views } from './session';
import home from './widgets/glance';
import live from './widgets/live';
import { look } from './widgets/look';

// The Home Screen and Lock Screen widget, and the card of a pickup or a return on the Lock Screen and in the Dynamic Island
// (REQ-120). The words come from the site (src/features/mobile/glance-view.ts). With nobody signed in the site forgets the
// phone and answers "auth". A keychain that is still locked throws, which leaves everything as it is.
const site = new URL((Constants.expoConfig?.extra as { apiBase?: string } | undefined)?.apiBase ?? 'https://ajar.rent').origin;
export const glance = createGlance({
  platform, app: Constants.expoConfig?.version ?? '0.0.0', look, home: home as HomeWidget | null, live: live as LiveFactory | null,
  onStartToken: addPushToStartTokenListener,
  pictures: widgetPictures(site),
  phone: async () => (Device.isDevice ? fcmToken() : null),
  async read(p): Promise<GlanceAnswer> {
    const r = await views.post<Exclude<GlanceAnswer, 'out' | null>>('/glance', p);
    return r.ok ? r.data : r.code === 'auth' ? 'out' : null;
  },
  async card(c) {
    const r = await views.post('/glance/card', c);
    if (!r.ok) throw new Error(`glance card: ${r.code}`);
  },
  report: (e, part) => report(e, `glance ${part}`)
});
onAct((path) => { if (changesGlance(path)) void glance.run(true); });
