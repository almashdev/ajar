import { createNavigationContainerRef, StackActions } from '@react-navigation/native';
import { Linking } from 'react-native';
import Constants from 'expo-constants';
import { sessionChanging } from './changes';
import { split } from './path';

export const navRef = createNavigationContainerRef<{ Portals: undefined; View: { path: string } }>();
const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string };
const site = new URL(extra.apiBase ?? 'https://ajar.rent').origin;
/** The site's own address, for a link a person sends on. */
export const SITE = site;

// The tabs on the screen now (src/Shell.tsx tells us) and the one asked for from elsewhere: a link to a page that is a tab
// switches to it. `wanted` waits when the tab is not there yet (just signed in, still reading who it is).
let tabs: string[] = [];
let wanted: string | null = null;
const listeners = new Set<() => void>();
export const setTabs = (paths: string[]) => { tabs = paths; };
export const takeTab = (): string | null => { const w = wanted && tabs.includes(wanted) ? wanted : null; if (w) wanted = null; return w; };
export const onTab = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function openTab(path: string) {
  wanted = path;
  navRef.dispatch(StackActions.popTo('Portals'));
  for (const fn of [...listeners]) fn();
}
/** A link from an email or a text that names a tab. It waits for the tabs when the app is only starting. */
export const openLinkedTab = (path: string) => { if (navRef.isReady()) openTab(path); else wanted = path; };
/** The home screen: the portals. */
export const goHome = () => { if (navRef.isReady()) openTab('/'); };
let waiting: string | null = null;
/** A link that arrived before the app was ready (a tapped alert that opened it) opens as soon as it is. */
export const navReady = () => { const w = waiting; waiting = null; if (w) go(w); };
/** The one place that opens a route. Phone, text and mail links and other sites leave the app; a page that must be done on
 *  the website (paying) opens in the phone's browser, through an address Android does not hand back to the app (src/lib/native/open.ts); site files open for download. */
export function go(to: string): void {
  if (/^https?:/.test(to) && new URL(to).origin === site) { const u = new URL(to); Linking.openURL(`${site}/api/app-links/open?to=${encodeURIComponent(u.pathname + u.search)}`).catch(() => {}); return; }
  if (/^(https?:|mailto:|tel:|sms:)/.test(to)) { Linking.openURL(to).catch(() => {}); return; }
  if (to.startsWith('/media/')) { Linking.openURL(new URL(to, site).toString()).catch(() => {}); return; }
  if (!navRef.isReady()) { waiting = to; return; }
  const { path, query } = split(to);
  if (path === '/' || path === '/app') return goHome();
  if ((!query && tabs.includes(path)) || (path === '/account' && sessionChanging())) return openTab(path);
  // a finished sign-in is replaced by the page it was for, so Back never returns to it
  const at = navRef.getCurrentRoute()?.params as { path?: string } | undefined;
  const step = sessionChanging() && /^\/(sign-in|create-account)/.test(at?.path ?? '');
  navRef.dispatch(step ? StackActions.replace('View', { path: to }) : StackActions.push('View', { path: to }));
}
