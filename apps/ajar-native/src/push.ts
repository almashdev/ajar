import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Device from 'expo-device';
import { getInitialNotification, getMessaging, getToken, onMessage, onNotificationOpenedApp, onTokenRefresh, registerDeviceForRemoteMessages } from '@react-native-firebase/messaging';
import { alertPath } from './alerts';
import { theme } from './theme';
import { api, platform } from './session';

// Phone alerts: the site sends through Firebase Cloud Messaging on both platforms (@almash/kit/push; iPhone through
// APNs with the key in Firebase), so the app registers its FCM token, never the raw APNs one. The topics and quiet hours
// are the person's notification choices on the server. Standard file from the kit (node_modules/@almash/kit/bin/native-app-scaffold.mjs).
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }) });

export async function fcmToken(): Promise<string> {
  if (platform === 'ios') await registerDeviceForRemoteMessages(getMessaging());
  return getToken(getMessaging());
}
// The site sends every alert to this Android channel (@almash/kit/push); without it Android shows them quietly under "Miscellaneous".
const channel = () => (platform === 'android' ? Notifications.setNotificationChannelAsync('alerts', { name: 'Rentals and messages', importance: Notifications.AndroidImportance.HIGH, lightColor: theme.light.accent }) : Promise.resolve(null));
/** The number on the app's icon: updates not read yet. */
export const setBadge = (n: number) => { Notifications.setBadgeCountAsync(n).catch(() => {}); };
/** Opens the page of a tapped alert, whether it opened the app, brought it back, or arrived while it was open. */
export function onAlertOpened(open: (path: string) => void): () => void {
  let last = '', at = 0;
  const tapped = (x: unknown) => {
    const p = alertPath(x);
    // the phone may tell both Firebase and Expo about one tap
    if (!p || (p === last && Date.now() - at < 3000)) return;
    last = p; at = Date.now(); open(p);
  };
  void channel()?.catch(() => {});
  const cold = Notifications.getLastNotificationResponse();
  if (cold) { tapped(cold); Notifications.clearLastNotificationResponse(); }
  void getInitialNotification(getMessaging()).then((m) => m && tapped(m)).catch(() => {});
  const a = Notifications.addNotificationResponseReceivedListener(tapped);
  const b = onNotificationOpenedApp(getMessaging(), tapped);
  // Android shows nothing by itself while the app is open, so the app shows it; the iPhone does (the handler above)
  const c = onMessage(getMessaging(), async (m) => {
    if (platform !== 'android' || !m.notification) return;
    await Notifications.scheduleNotificationAsync({ content: { title: m.notification.title ?? 'Ajar', body: m.notification.body ?? '', data: { url: m.data?.url } }, trigger: { channelId: 'alerts' } });
  });
  return () => { a.remove(); b(); c(); };
}
const device = () => Device.modelName ?? 'Phone';

export async function turnOnAlerts(): Promise<{ ok: boolean; message: string }> {
  if (!Device.isDevice) return { ok: false, message: 'Alerts work on a phone, not a simulator.' };
  await channel(); // Android 13 and later asks for permission only once a channel exists
  const cur = await Notifications.getPermissionsAsync();
  const p = cur.granted ? cur : await Notifications.requestPermissionsAsync();
  if (!p.granted) return { ok: false, message: 'Alerts are off for Ajar in your phone settings. Turn them on there, then try again.' };
  const token = await fcmToken().catch(() => null);
  if (!token) return { ok: false, message: 'Your phone did not answer. Check your connection and try again.' };
  const r = await api.pushRegister(token, platform, device());
  if (!r.ok) return { ok: false, message: r.error };
  await SecureStore.deleteItemAsync(OFF);
  return { ok: true, message: 'Alerts are on for this phone.' };
}
let stopRefresh: (() => void) | null = null;
/** Re-register on every start and whenever Firebase rotates the token, so alerts never stop silently. */
export async function refreshAlerts(): Promise<void> {
  if (!(await alertsOn())) return; // stays off until the person turns it on again
  if (Device.isDevice) await api.pushRegister(await fcmToken(), platform, device());
  stopRefresh?.();
  stopRefresh = onTokenRefresh(getMessaging(), (t: string) => { void api.pushRegister(t, platform, device()); });
}
export async function turnOffAlerts(): Promise<void> {
  const t = Device.isDevice ? await fcmToken().catch(() => null) : null;
  await SecureStore.setItemAsync(OFF, '1');
  await api.pushRemove(t);
}
/** Alerts are allowed on this phone and it was not turned off here. */
const OFF = 'ajar.alerts.off';
export async function alertsOn(): Promise<boolean> { return (await Notifications.getPermissionsAsync()).granted && (await SecureStore.getItemAsync(OFF)) !== '1'; }
