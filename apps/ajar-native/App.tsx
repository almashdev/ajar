import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme, type LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ScreenGuard } from '@almash/kit/native-app/problem';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import * as QuickActions from 'expo-quick-actions';
import { useGlance, useQuickActions } from '@almash/kit/native-app/useGlance';
import { lockDue } from '@almash/kit/native/shell';
import { ThemeProvider, useTheme, Screen, H1, P, Button, Skeleton } from './src/ui';
import { api, biometricOn, getToken, lastRoles, saveRoles, setToken, unlock, views } from './src/session';
import { onAlertOpened, refreshAlerts, setBadge } from './src/push';
import { go, navReady, navRef, openLinkedTab } from './src/nav';
import { isTab } from './src/portals';
import { glance } from './src/glance';
import { QUICK } from './src/quick';
import { onSessionChange, sessionSettled } from './src/changes';
import { screenFor } from './src/routes';
import { appPath } from './src/alerts';
import { ViewScreen } from './src/ViewScreen';
import { Shell } from './src/Shell';
import { UploadTray } from '@almash/kit/native-app/upload-parts';
import { useLayout } from '@almash/kit/native-app/Layout';
import { setPerson, uploads } from './src/uploads';
import { HIT } from './src/theme';
import { BarFrame, BarProvider } from '@almash/kit/native-app/bar';
import { barFor } from './src/bar';

type Stack = { Portals: undefined; View: { path: string } };
const S = createNativeStackNavigator<Stack>();
// Links from emails and texts (universal links and app links on ajar.rent) open the same path in the app.
// Who is signed in, for a link that names a tab: kept current each time the server says.
const linked = { roles: [] as string[] };
const linking: LinkingOptions<Stack> = {
  prefixes: ['https://ajar.rent', 'https://www.ajar.rent', 'ajar://', Linking.createURL('/')],
  getStateFromPath: (p) => {
    const asked = appPath(p.startsWith('/') ? p : `/${p}`) ?? '/', path = asked === '/app' ? '/' : asked;
    if (isTab(path, linked.roles)) { openLinkedTab(path); return undefined; }
    return { routes: [{ name: 'Portals' }, { name: 'View', params: { path } }] };
  }
};
type Who = { roles: string[]; unread: number; people: number; /** the site's phone line, where it has one */ phone: string | null };

function Main({ who }: { who: Who }) {
  const { c, dark } = useTheme(), { cls } = useLayout(), [tabs, setTabs] = useState(true);
  const base = dark ? DarkTheme : DefaultTheme;
  return (
    <BarProvider bar={barFor(who)}>
    <NavigationContainer ref={navRef} onReady={() => { setTabs(navRef.getCurrentRoute()?.name !== 'View'); navReady(); }} onStateChange={() => setTabs(navRef.getCurrentRoute()?.name !== 'View')} linking={linking} theme={{ ...base, colors: { ...base.colors, primary: c.ink, background: c.bg, card: c.bg, text: c.text, border: c.line } }}>
      <S.Navigator screenOptions={{ headerShadowVisible: false }}>
        <S.Screen name="Portals" options={{ headerShown: false, title: 'Ajar' }}>{() => <Shell roles={who.roles} unread={who.unread} people={who.people} />}</S.Screen>
        <S.Screen name="View" options={{ headerShown: false, title: '' }}>{({ route }) => { const { path } = route.params, own = screenFor(path), C = own?.[0] ?? ViewScreen; return <BarFrame at={{ path }} title={own?.[1]}><ScreenGuard><C path={path} /></ScreenGuard></BarFrame>; }}</S.Screen>
      </S.Navigator>
      {/* photos on their way, over every screen; src/uploads.ts knows whose they are */}
      <UploadTray box={uploads} user={undefined} open={go} bottom={tabs && cls === 'compact' ? HIT + 8 : 0} />
    </NavigationContainer>
    </BarProvider>
  );
}
const Plain = ({ children }: { children: React.ReactNode }) => { const { c } = useTheme(); return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}><Screen>{children}</Screen></SafeAreaView>; };

function Root() {
  const { c } = useTheme();
  const [state, setState] = useState<'loading' | 'update' | 'ready'>('loading');
  const [locked, setLocked] = useState(false);
  const [who, setWho] = useState<Who>({ roles: [], unread: 0, people: 0, phone: null });
  const read = useRef(false);
  /** Who is signed in, from the server. With no signal the app keeps the last answer: each screen then says it is offline. */
  const check = useCallback(async (changed: boolean) => {
    const m = await api.meta();
    if (!m.ok && m.code === 'update_app') return setState('update');
    let roles: string[] = [], unread = 0;
    const t = await getToken();
    if (t) {
      const s = await views.get<{ id?: string | null; roles: string[]; unread?: number }>('/session');
      if (s.ok) { roles = s.data.roles; unread = s.data.unread ?? 0; if (!roles.length && t === (await getToken())) await setToken(null, true); /* ended or expired */ }
      else roles = await lastRoles();
      if (roles.length) await setPerson(t, s.ok ? s.data.id ?? null : undefined);
      if (roles.includes('member') || roles.includes('staff')) refreshAlerts().catch(() => {});
    }
    read.current = true;
    linked.roles = roles;
    await saveRoles(roles);
    setBadge(unread);
    setWho((w) => ({ roles: w.roles.join() === roles.join() ? w.roles : roles, unread, people: w.people + (changed ? 1 : 0), phone: m.ok ? m.data.phone ?? null : w.phone }));
    sessionSettled();
    setState('ready');
  }, []);
  const askUnlock = useCallback(async () => {
    if (!(await unlock())) return;
    setLocked(false);
    if (!read.current) await check(false);
  }, [check]);
  // the lock covers the app from the first moment; the pages behind it are not shown until it opens
  useEffect(() => {
    const begin = () => { Promise.all([getToken(), biometricOn()]).then(([t, on]) => { if (t && on) { setLocked(true); void askUnlock(); } return check(false); }).catch(() => setState('ready')); };
    if (AppState.currentState !== 'background') { begin(); return; }
    // an alert can start the app behind the Lock Screen (it renews the widget): Face ID and the sign-in wait for the front
    const s = AppState.addEventListener('change', (a) => { if (a === 'active') { s.remove(); begin(); } });
    // it came to the front before the listener was there
    if ((AppState.currentState as string) === 'active') { s.remove(); begin(); }
    return () => s.remove();
  }, [check, askUnlock]);
  useGlance(glance, `${who.people}:${who.roles.join()}`, state === 'ready');
  useQuickActions(QuickActions, QUICK, who.roles, go, state === 'ready');
  useEffect(() => onSessionChange(() => { void check(true); }), [check]);
  useEffect(() => onAlertOpened(go), []);
  // Back after five minutes away: Face ID or the fingerprint again, when it is on. Not after a shorter absence: the unlock
  // panel itself, the camera and a sign-in in the browser all put the app aside for a moment.
  const away = useRef<number | null>(null);
  useEffect(() => {
    const s = AppState.addEventListener('change', (a) => {
      if (a === 'background') away.current ??= Date.now();
      if (a !== 'active' || away.current === null) return;
      const due = lockDue(away.current, Date.now());
      away.current = null;
      void check(false);
      if (due) Promise.all([getToken(), biometricOn()]).then(([t, on]) => { if (t && on) { setLocked(true); void askUnlock(); } });
    });
    return () => s.remove();
  }, [check, askUnlock]);

  if (state === 'update') return <Plain><H1>Update Ajar</H1><P>This version is too old to keep your rentals up to date.</P><Button title="Open the store" onPress={() => Linking.openURL('https://ajar.rent/app')} /></Plain>;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {state === 'loading' ? <Plain><Skeleton lines={6} /></Plain> : <View style={{ flex: 1 }} accessibilityElementsHidden={locked} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'}><Main who={who} /></View>}
      {locked ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: c.bg }}><Plain><H1>Ajar is locked</H1><P>Use Face ID, your fingerprint or your passcode.</P><Button title="Unlock" onPress={askUnlock} /></Plain></View> : null}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><ThemeProvider><StatusBar style="auto" /><ScreenGuard><Root /></ScreenGuard></ThemeProvider></SafeAreaProvider>;
}
