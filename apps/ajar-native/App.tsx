import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme, type LinkingOptions } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ScreenGuard } from '@almash/kit/native-app/problem';
import { PortalShell, type Portal } from '@almash/kit/native-app/PortalShell';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { ThemeProvider, useTheme, Screen, H1, Button, Skeleton } from './src/ui';
import { api, getToken, setToken, unlock, views } from './src/session';
import { refreshAlerts } from './src/push';
import { navRef } from './src/nav';
import { onSessionChange } from './src/changes';
import { screenFor } from './src/routes';
import { ViewScreen } from './src/ViewScreen';
import { publicPortal } from './src/portals/public';
import { accountPortal } from './src/portals/account';
import { investorPortal } from './src/portals/investor';
import { staffPortal } from './src/portals/staff';
import { adminPortal } from './src/portals/admin';

type Stack = { Portals: undefined; View: { path: string } };
const S = createNativeStackNavigator<Stack>();
const PORTALS: Portal[] = [...publicPortal, ...accountPortal, ...investorPortal, ...staffPortal, ...adminPortal];
// Links from emails and texts (universal links and app links on ajar.rent) open the same path in the app.
const linking: LinkingOptions<Stack> = {
  prefixes: ['https://ajar.rent', 'ajar://', Linking.createURL('/')],
  getStateFromPath: (p) => {
    const path = p.startsWith('/') ? p : `/${p}`;
    return { routes: path === '/' || path === '/app' ? [{ name: 'Portals' }] : [{ name: 'Portals' }, { name: 'View', params: { path } }] };
  }
};

function Main({ roles }: { roles: string[] }) {
  const { c } = useTheme();
  const base = c.bg === '#0F1A17' ? DarkTheme : DefaultTheme;
  return (
    <NavigationContainer ref={navRef} linking={linking} theme={{ ...base, colors: { ...base.colors, primary: c.ink, background: c.bg, card: c.card, text: c.text, border: c.line } }}>
      <S.Navigator screenLayout={({ children }) => <ScreenGuard>{children}</ScreenGuard>}>
        <S.Screen name="Portals" options={{ headerShown: false }}>{() => <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top', 'bottom']}><PortalShell key={roles.join()} portals={PORTALS} roles={['public', ...roles]} /></SafeAreaView>}</S.Screen>
        <S.Screen name="View" options={{ title: '' }}>{({ route }) => { const C = screenFor(route.params.path); return C ? <C path={route.params.path} /> : <ViewScreen path={route.params.path} />; }}</S.Screen>
      </S.Navigator>
    </NavigationContainer>
  );
}

function Root() {
  const [state, setState] = useState<'loading' | 'locked' | 'update' | 'ready'>('loading');
  const [roles, setRoles] = useState<string[]>([]);
  const check = useCallback(async () => {
    const m = await api.meta();
    if (!m.ok && m.code === 'update_app') return setState('update');
    let next: string[] = [];
    if (await getToken()) {
      if (!(await unlock())) return setState('locked');
      const s = await views.get<{ roles: string[] }>('/session');
      if (s.ok) {
        next = s.data.roles;
        if (!next.length) await setToken(null); // ended or expired
        if (next.includes('member')) refreshAlerts().catch(() => {});
      }
    }
    setRoles(next);
    setState('ready');
  }, []);
  useEffect(() => { Promise.resolve().then(check); }, [check]);
  useEffect(() => onSessionChange(() => { void check(); }), [check]);
  // coming back to the app asks for Face ID or fingerprint again, when it is on
  useEffect(() => {
    if (state !== 'ready' || !roles.length) return;
    const s = AppState.addEventListener('change', (a) => { if (a === 'active') unlock().then((ok) => { if (!ok) setState('locked'); }); });
    return () => s.remove();
  }, [state, roles.length]);
  if (state === 'loading') return <Screen><Skeleton rows={4} /></Screen>;
  if (state === 'update') return <Screen><H1>Update Ajar</H1><Button title="Open the store" onPress={() => Linking.openURL('https://ajar.rent/app')} /></Screen>;
  if (state === 'locked') return <Screen><H1>Ajar is locked</H1><Button title="Unlock" onPress={check} /></Screen>;
  return <Main roles={roles} />;
}

export default function App() {
  return <SafeAreaProvider><ThemeProvider><StatusBar style="auto" /><ScreenGuard><Root /></ScreenGuard></ThemeProvider></SafeAreaProvider>;
}
