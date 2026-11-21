import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme, type LinkingOptions, type NavigatorScreenParams } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { ThemeProvider, useTheme, Screen, H1, Button, Skeleton } from './src/ui';
import { api, getToken, setToken, unlock } from './src/session';
import { refreshAlerts } from './src/push';
import { SignIn } from './src/screens/SignIn';
import { Explore } from './src/screens/Explore';
import { Listing } from './src/screens/Listing';
import { Rentals } from './src/screens/Rentals';
import { Request } from './src/screens/Request';
import { Updates } from './src/screens/Updates';
import { Settings } from './src/screens/Settings';

type TabList = { Explore: undefined; Rentals: undefined; Updates: undefined; Settings: undefined };
type Stack = { Tabs: NavigatorScreenParams<TabList> | undefined; Listing: { slug: string }; Request: { id: string } };
const S = createNativeStackNavigator<Stack>();
const T = createBottomTabNavigator<TabList>();
// Links from emails and texts (universal links and app links on ajar.rent) open the matching screen.
const linking: LinkingOptions<Stack> = { prefixes: ['https://ajar.rent', 'ajar://', Linking.createURL('/')], config: { screens: { Listing: 'listing/:slug', Request: 'account/requests/:id', Tabs: { screens: { Explore: 'search', Rentals: 'account', Updates: 'account/updates', Settings: 'account/notifications' } } } } };

function Main({ signedOut }: { signedOut: () => void }) {
  const { c } = useTheme();
  return (
    <NavigationContainer linking={linking} theme={{ ...(c.bg === '#0F1A17' ? DarkTheme : DefaultTheme), colors: { ...(c.bg === '#0F1A17' ? DarkTheme : DefaultTheme).colors, primary: c.ink, background: c.bg, card: c.card, text: c.text, border: c.line } }}>
      <S.Navigator>
        <S.Screen name="Tabs" options={{ headerShown: false }}>{({ navigation }) => (
          <T.Navigator screenOptions={{ tabBarActiveTintColor: c.ink, tabBarLabelStyle: { fontSize: 12 } }}>
            <T.Screen name="Explore" options={{ title: 'Explore' }}>{() => <Explore open={(slug) => navigation.navigate('Listing', { slug })} />}</T.Screen>
            <T.Screen name="Rentals" options={{ title: 'Rentals' }}>{() => <Rentals openRequest={(id) => navigation.navigate('Request', { id })} />}</T.Screen>
            <T.Screen name="Updates" options={{ title: 'Updates' }} component={Updates} />
            <T.Screen name="Settings" options={{ title: 'Settings' }}>{() => <Settings signedOut={signedOut} />}</T.Screen>
          </T.Navigator>
        )}</S.Screen>
        <S.Screen name="Listing" options={{ title: '' }}>{({ route }) => <Listing slug={route.params.slug} />}</S.Screen>
        <S.Screen name="Request" options={{ title: 'Rental' }}>{({ route }) => <Request id={route.params.id} />}</S.Screen>
      </S.Navigator>
    </NavigationContainer>
  );
}

function Root() {
  const [state, setState] = useState<'loading' | 'out' | 'locked' | 'in' | 'update'>('loading');
  const check = useCallback(async () => {
    const m = await api.meta();
    if (!m.ok && m.code === 'update_app') return setState('update');
    if (!(await getToken())) return setState('out');
    if (!(await unlock())) return setState('locked');
    const me = await api.me();
    if (!me.ok && me.code === 'auth') { await setToken(null); return setState('out'); }
    setState('in'); refreshAlerts().catch(() => {});
  }, []);
  useEffect(() => { Promise.resolve().then(check); }, [check]);
  // coming back to the app asks for Face ID or fingerprint again, when it is on
  useEffect(() => {
    if (state !== 'in') return;
    const s = AppState.addEventListener('change', (a) => { if (a === 'active') unlock().then((ok) => { if (!ok) setState('locked'); }); });
    return () => s.remove();
  }, [state]);
  if (state === 'loading') return <Screen><Skeleton rows={4} /></Screen>;
  if (state === 'update') return <Screen><H1>Update Ajar</H1><Button title="Open the store" onPress={() => Linking.openURL('https://ajar.rent/app')} /></Screen>;
  if (state === 'out') return <SignIn onDone={check} />;
  if (state === 'locked') return <Screen><H1>Ajar is locked</H1><Button title="Unlock" onPress={check} /></Screen>;
  return <Main signedOut={() => setState('out')} />;
}

export default function App() {
  return <SafeAreaProvider><ThemeProvider><StatusBar style="auto" /><Root /></ThemeProvider></SafeAreaProvider>;
}
