import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Button, H1, Note, P, Screen, success } from '../ui';
import { setToken, views } from '../session';
import { goHome } from '../nav';
import { sessionChanged } from '../changes';
import { PROBLEM, pendingFor, readCallback } from '../staff-signin';

// Team sign-in: only through the Almash hub with its two-step check, in the phone's own browser. The secret verifier stays
// in the Keychain or Keystore and never goes through the browser, so a code caught by another app is worthless.
const KEY = 'ajar.staff-flow';
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const handled = new Set<string>();

export function StaffSignIn({ path }: { path?: string }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);

  const finish = useCallback(async (url: string | null) => {
    const cb = readCallback(url);
    if (!cb || !url || handled.has(url)) return;
    handled.add(url);
    if ('problem' in cb) return setMsg({ kind: 'bad', text: PROBLEM[cb.problem]! });
    setBusy(true);
    const p = pendingFor(await SecureStore.getItemAsync(KEY, opts), cb);
    await SecureStore.deleteItemAsync(KEY, opts);
    const r = p.ok ? await views.post<{ token: string }>('/auth/staff/exchange', { code: cb.code, verifier: p.verifier }) : null;
    setBusy(false);
    if (!p.ok) return setMsg({ kind: 'bad', text: PROBLEM[p.problem]! });
    if (!r?.ok) return setMsg({ kind: 'bad', text: r?.error ?? PROBLEM.assertion! });
    await setToken(r.data.token);
    success();
    sessionChanged();
    goHome();
  }, []);

  // the callback link opens this screen (path), or arrives while it is open
  useEffect(() => {
    if (path?.startsWith('/app/staff-callback')) void Promise.resolve().then(() => finish(`https://ajar.rent${path}`));
    const s = Linking.addEventListener('url', (e) => { void finish(e.url); });
    return () => s.remove();
  }, [finish, path]);

  const start = async () => {
    setBusy(true); setMsg(null);
    const r = await views.post<{ url: string; verifier: string; state: string }>('/auth/staff/start');
    setBusy(false);
    if (!r.ok) return setMsg({ kind: 'bad', text: r.error });
    await SecureStore.setItemAsync(KEY, JSON.stringify({ verifier: r.data.verifier, state: r.data.state, at: Date.now() }), opts);
    await Linking.openURL(r.data.url).catch(() => setMsg({ kind: 'bad', text: PROBLEM.assertion! }));
  };

  return (
    <Screen>
      <H1>Team sign-in</H1>
      <P quiet>The team signs in through the Almash hub with two-step sign-in.</P>
      {msg ? <Note kind={msg.kind}>{msg.text}</Note> : null}
      <Button title="Sign in with the Almash hub" onPress={start} busy={busy} />
    </Screen>
  );
}
