import { useEffect, useState } from 'react';
import { Linking, ScrollView, Switch, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { api, biometricOn, setBiometric, setToken } from '../session';
import { turnOffAlerts, turnOnAlerts } from '../push';
import { Button, Card, H1, Note, P, Screen, Skeleton, success, useTheme } from '../ui';
import { space } from '../theme';

type T = { code: string; label: string; locked: boolean; email: boolean; push: boolean; text: boolean };
type Prefs = { types: T[]; frequency: string; quiet_on: boolean; quiet_from: string; quiet_until: string };
export function Settings({ signedOut }: { signedOut: () => void }) {
  const { c } = useTheme();
  const [p, setP] = useState<Prefs | null>(null); const [bio, setBio] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { api.notifications().then((r) => r.ok && setP(r.data as Prefs)); biometricOn().then(setBio); }, []);
  const flip = (code: string, ch: 'email' | 'push' | 'text') => setP((x) => x && { ...x, types: x.types.map((t) => (t.code === code && !t.locked ? { ...t, [ch]: !t[ch] } : t)) });
  async function save() {
    if (!p) return;
    setBusy(true);
    const r = await api.saveNotifications({ types: Object.fromEntries(p.types.map((t) => [t.code, { email: t.email, push: t.push, text: t.text }])), frequency: p.frequency, quiet_on: p.quiet_on, quiet_from: p.quiet_from, quiet_until: p.quiet_until });
    setBusy(false);
    setMsg(r.ok ? { kind: 'ok', text: 'Saved. Receipts, charges, bookings, agreements and security notices always come at once.' } : { kind: 'bad', text: r.error });
    if (r.ok) success();
  }
  return (
    <ScrollView>
      <Screen>
        <H1>Settings</H1>
        <Card>
          <P>Phone alerts</P>
          <Button title="Turn alerts on" onPress={async () => { const r = await turnOnAlerts(); setMsg({ kind: r.ok ? 'ok' : 'bad', text: r.message }); }} />
          <Button kind="quiet" title="Stop alerts on this phone" onPress={async () => { await turnOffAlerts(); setMsg({ kind: 'ok', text: 'Alerts are off for this phone.' }); }} />
        </Card>
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m }}>
            <Text style={{ flex: 1, fontSize: 16, color: c.text }}>Unlock with Face ID or fingerprint</Text>
            <Switch value={bio} onValueChange={async (v) => { if (await setBiometric(v)) setBio(v); }} accessibilityLabel="Unlock with Face ID or fingerprint" />
          </View>
        </Card>
        <Card>
          <P>What we send you</P>
          {p === null ? <Skeleton rows={3} height={40} /> : p.types.map((t) => (
            <View key={t.code} style={{ gap: space.xs }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{t.label}{t.locked ? ' (always on)' : ''}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.l }}>
                {(['email', 'push', 'text'] as const).map((ch) => (
                  <View key={ch} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                    <Switch value={t[ch]} disabled={t.locked} onValueChange={() => flip(t.code, ch)} accessibilityLabel={`${t.label} by ${ch === 'push' ? 'phone alert' : ch}`} />
                    <Text style={{ color: c.text2 }}>{ch === 'push' ? 'Alert' : ch === 'email' ? 'Email' : 'Text'}</Text>
                  </View>
                ))}
              </View>
            </View>
          ))}
          <Button title="Save choices" onPress={save} busy={busy} disabled={!p} />
        </Card>
        {msg ? <Note kind={msg.kind}>{msg.text}</Note> : null}
        <Card>
          <Button kind="quiet" title="Team members: open the staff portal" onPress={() => WebBrowser.openBrowserAsync('https://ajar.rent/sso/start?next=/staff')} />
          <Button kind="quiet" title="Delete my account" onPress={() => Linking.openURL('https://ajar.rent/account/privacy')} />
          <Button kind="quiet" title="Sign out" onPress={async () => { await api.signOut(); await setToken(null); signedOut(); }} />
        </Card>
      </Screen>
    </ScrollView>
  );
}
