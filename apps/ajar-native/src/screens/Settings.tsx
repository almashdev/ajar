import { useEffect, useState } from 'react';
import { Linking, Switch, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { go } from '../nav';
import { api, biometricOn, getToken, setBiometric, setToken } from '../session';
import { alertsOn, turnOffAlerts, turnOnAlerts } from '../push';
import { sessionChanged } from '../changes';
import { Button, Card, Note, P, Screen, useTheme } from '../ui';
import { HIT, space, type } from '../theme';
import { Rows } from '../blocks/Lists';

/** What lives on this phone: alerts, the lock, and signing out. Everything else about the account is on the server's pages. */
export function Settings(_: { path?: string }) {
  const { c } = useTheme();
  const [bio, setBio] = useState(false), [alerts, setAlerts] = useState(false), [signedIn, setSignedIn] = useState(false), [team, setTeam] = useState(false), [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);
  useEffect(() => { Promise.all([biometricOn(), alertsOn(), getToken()]).then(([b, a, t]) => { setBio(b); setAlerts(a); setSignedIn(!!t && !/^[si]\./.test(t)); setTeam(!!t?.startsWith('s.')); }).catch(() => {}); }, []);
  const flip = (fn: () => Promise<{ kind: 'ok' | 'bad'; text: string }>) => async () => { setBusy(true); setMsg(await fn().catch(() => ({ kind: 'bad' as const, text: 'That did not work. Try again.' }))); setBusy(false); };
  const alertSwitch = (v: boolean) => flip(async () => {
    if (!v) { await turnOffAlerts(); setAlerts(false); return { kind: 'ok', text: 'Alerts are off for this phone.' }; }
    const r = await turnOnAlerts();
    setAlerts(r.ok);
    return { kind: r.ok ? 'ok' : 'bad', text: r.message };
  })();
  const lockSwitch = (v: boolean) => flip(async () => {
    if (!(await setBiometric(v))) return { kind: 'bad', text: 'Set up Face ID, a fingerprint or a passcode in your phone settings first.' };
    setBio(v);
    return { kind: 'ok', text: v ? 'Ajar locks after five minutes away.' : 'The lock is off.' };
  })();
  const line = (label: string, help: string, value: boolean, onChange: (v: boolean) => void) => (
    <View style={{ minHeight: HIT, flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <View style={{ flex: 1, gap: 2 }}><Text style={{ fontSize: type.body, fontWeight: '600', color: c.text }}>{label}</Text><Text style={{ fontSize: type.small, color: c.text2 }}>{help}</Text></View>
      {/* style-allow: a switch's knob is white in both themes, as the phone draws it */}
      <Switch style={{ alignSelf: 'center' }} value={value} disabled={busy} onValueChange={onChange} accessibilityLabel={label} trackColor={{ true: c.ok, false: c.surface }} thumbColor="#FFFFFF" {...({ activeThumbColor: '#FFFFFF' } as object)} />
    </View>);
  return (
    <Screen>
      {signedIn || team ? <Card>
        {line('Phone alerts', 'Requests, offers, pickups, messages and payouts. Turning them on sends a test alert.', alerts, alertSwitch)}
        {line('Lock with Face ID or fingerprint', 'Asks again after five minutes away.', bio, lockSwitch)}
      </Card> : <Card><P>Sign in to turn on phone alerts and the lock.</P><Button title="Sign in" onPress={() => go('/sign-in?next=%2Faccount')} /></Card>}
      {msg ? <Note kind={msg.kind}>{msg.text}</Note> : null}
      {msg?.kind === 'bad' && /phone settings/.test(msg.text) ? <Button kind="quiet" title="Open my phone settings" onPress={() => { Linking.openSettings().catch(() => {}); }} /> : null}
      {signedIn ? <Rows go={go} items={[{ id: 'profile', title: 'My profile', to: '/account/profile' }, { id: 'send', title: 'What we send you', to: '/account/notifications' }, { id: 'privacy', title: 'My data and deleting my account', to: '/account/privacy' }]} /> : null}
      <Rows go={go} items={[{ id: 'staff', title: 'Team sign-in', to: '/staff-sign-in' }, { id: 'investor', title: 'Investor sign-in', to: '/investor/sign-in' }]} />
      {signedIn ? <Button kind="quiet" title="Sign out" onPress={async () => { await turnOffAlerts().catch(() => {}); await api.signOut(); await setToken(null); sessionChanged(); go('/'); }} /> : null}
      <P quiet>{`Ajar ${Constants.expoConfig?.version ?? ''}`}</P>
    </Screen>
  );
}
