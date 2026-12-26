// The app's entry on a Simulator only: .github/workflows/simulator-look.yml copies this file over index.ts before it builds, so
// it is never in a build for a phone. It asks the demo stack on the same Mac (demo.mjs) who should be signed in, keeps that
// made-up person's sign-in, and then starts the real app.
import { useEffect, useState, type ComponentType } from 'react';
import { registerRootComponent } from 'expo';
import * as SecureStore from 'expo-secure-store';
import { startErrorReports } from '@almash/kit/native-app/problem';

// a page that failed to draw is kept by the demo site; the workflow fails on it, because a picture alone passes
startErrorReports({ url: 'http://127.0.0.1:3108/api/client-error', version: 'simulator' });

const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
async function signIn() {
  const { token } = (await (await fetch('http://127.0.0.1:3403/__person')).json()) as { token: string | null };
  await SecureStore.deleteItemAsync('ajar.roles');
  if (token) await SecureStore.setItemAsync('ajar.token', token, opts); else await SecureStore.deleteItemAsync('ajar.token', opts);
}
function Demo() {
  const [App, setApp] = useState<ComponentType | null>(null);
  useEffect(() => { signIn().catch((e) => console.error('no demo person', e)).finally(() => { const real = require('./App').default as ComponentType; setApp(() => real); }); }, []);
  return App ? <App /> : null;
}
registerRootComponent(Demo);
