import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { api, platform } from './session';

// Phone alerts: the native push token (APNs on iPhone, FCM on Android) is registered with the site, which sends
// through its own push job. The topics and quiet hours are the member's notification choices on the server.
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }) });

export async function turnOnAlerts(): Promise<{ ok: boolean; message: string }> {
  if (!Device.isDevice) return { ok: false, message: 'Alerts work on a phone, not a simulator.' };
  const cur = await Notifications.getPermissionsAsync();
  const p = cur.granted ? cur : await Notifications.requestPermissionsAsync();
  if (!p.granted) return { ok: false, message: 'Alerts are off for Ajar in your phone settings. Turn them on there, then try again.' };
  const t = await Notifications.getDevicePushTokenAsync();
  const r = await api.pushRegister(String(t.data), platform, Device.modelName ?? 'Phone');
  return r.ok ? { ok: true, message: 'Alerts are on for this phone.' } : { ok: false, message: r.error };
}
/** Re-register on every start: a token the phone rotated is sent again, so alerts never stop silently. */
export async function refreshAlerts(): Promise<void> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted && Device.isDevice) { const t = await Notifications.getDevicePushTokenAsync(); await api.pushRegister(String(t.data), platform, Device.modelName ?? 'Phone'); }
}
export async function turnOffAlerts(): Promise<void> {
  const t = Device.isDevice ? await Notifications.getDevicePushTokenAsync().catch(() => null) : null;
  await api.pushRemove(t ? String(t.data) : null);
}
