import { useEffect, useState } from 'react';
import { ScrollView, Switch, Text, View } from 'react-native';
import { go } from '../nav';
import { api, biometricOn, setBiometric, setToken } from '../session';
import { turnOffAlerts, turnOnAlerts } from '../push';
import { Button, Card, H1, Note, P, Screen, Skeleton, success, useTheme } from '../ui';
import { space } from '../theme';

export function Settings({ signedOut }: { signedOut: () => void }) {
  const { c } = useTheme();
  const [bio, setBio] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);
  useEffect(() => { biometricOn().then(setBio); }, []);
  return (
    <ScrollView>
      <Screen>
        <H1>Settings</H1>
        <Card>
          <Button title="My profile" kind="quiet" onPress={() => go('/account/profile')} />
          <Button title="What we send you" kind="quiet" onPress={() => go('/account/notifications')} />
        </Card>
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
        {msg ? <Note kind={msg.kind}>{msg.text}</Note> : null}
        <Card>
          <Button kind="quiet" title="Team members: open the staff portal" onPress={() => go('/staff-sign-in')} />
          <Button kind="quiet" title="Delete my account" onPress={() => go('/account/privacy')} />
          <Button kind="quiet" title="Investors: sign in" onPress={() => go('/investor/sign-in')} />
          <Button kind="quiet" title="Sign out" onPress={async () => { await api.signOut(); await setToken(null); signedOut(); }} />
        </Card>
      </Screen>
    </ScrollView>
  );
}
