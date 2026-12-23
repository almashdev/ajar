import { createNavigationContainerRef, StackActions } from '@react-navigation/native';
import { Linking } from 'react-native';
import Constants from 'expo-constants';
import { split } from './path';

export const navRef = createNavigationContainerRef<{ Portals: undefined; View: { path: string } }>();
const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string };
/** The home screen: the portals. */
export const goHome = () => { if (navRef.isReady()) navRef.dispatch(StackActions.popTo('Portals')); };
/** The one place that opens a route. Phone, text, mail and outside links leave the app; site files open for download. */
export function go(to: string): void {
  if (/^(https?:|mailto:|tel:|sms:)/.test(to)) { Linking.openURL(to).catch(() => {}); return; }
  if (to.startsWith('/media/')) { Linking.openURL(new URL(to, extra.apiBase ?? 'https://ajar.rent').toString()).catch(() => {}); return; }
  const { path } = split(to);
  if (path === '/' || path === '/account') return goHome();
  if (navRef.isReady()) navRef.dispatch(StackActions.push('View', { path: to }));
}
