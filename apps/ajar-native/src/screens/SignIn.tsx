import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform } from 'react-native';
import * as Device from 'expo-device';
import { Button, Field, H1, Note, P, Screen, success } from '../ui';
import { api, platform, setToken } from '../session';
import { APPLE_RELAY_NOTE, isAppleRelay } from '@almash/kit/forms/apple-relay';

export function SignIn({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const missing = [...(email.trim() ? [] : ['your email address']), ...(password ? [] : ['your password'])];
  async function go() {
    if (missing.length) { setErr(`Add ${missing.join(' and ')}.`); return; }
    setBusy(true); setErr(null);
    const r = await api.signIn(email.trim(), password, platform, Device.modelName ?? 'Phone');
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    await setToken(r.data.token); success(); onDone();
  }
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen>
        <H1>Sign in to Ajar</H1>
        <P quiet>Rent what you need from people nearby, and earn from what you own.</P>
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" autoCapitalize="none" inputMode="email" enterKeyHint="next" />
        {isAppleRelay(email) ? <Note kind="warn">{APPLE_RELAY_NOTE}</Note> : null}
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" enterKeyHint="go" onSubmitEditing={go} />
        {err ? <Note kind="bad">{err}</Note> : null}
        <Button title="Sign in" onPress={go} busy={busy} />
        <Button kind="quiet" title="Forgot password or new to Ajar" onPress={() => Linking.openURL('https://ajar.rent/sign-in')} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
