import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { createClient } from '@almash/kit/native-app/api-core';
import { createUpload } from '@almash/kit/native-app/files';
import { startSaved } from '@almash/kit/native-app/saved-files';
import { KEEP } from './kept';
import { createApi } from './api';
import { sessionChanged } from './changes';

// The token lives in the Keychain or Keystore only (never AsyncStorage), readable only while the phone is unlocked.
const KEY = 'ajar.token';
const LOCK = 'ajar.biometric';
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let cached: string | null | undefined;
export async function getToken(): Promise<string | null> { if (cached === undefined) cached = await SecureStore.getItemAsync(KEY, opts); return cached; }
const tokens = new Set<(t: string | null, ended: boolean) => void>();
/** Told before the sign-in on this phone changes. `ended`: the site ended the session, nobody pressed Sign out. */
export const onToken = (fn: (t: string | null, ended: boolean) => void) => { tokens.add(fn); };
export async function setToken(t: string | null, ended = false): Promise<void> { const was = cached; cached = t; if (was && was !== t) await saved.forget(was); for (const fn of tokens) fn(t, ended); if (t) await SecureStore.setItemAsync(KEY, t, opts); else await SecureStore.deleteItemAsync(KEY, opts); }

const extra = (Constants.expoConfig?.extra ?? {}) as { apiBase?: string; build?: number };
export const BASE = extra.apiBase ?? 'https://ajar.rent/api/m/v1';
export const BUILD = { 'x-ajar-build': String(extra.build ?? 1) };
/** What was opened before opens with no signal, for the person who opened it (src/kept.ts). */
const saved = startSaved({ base: BASE, keep: KEEP, version: Constants.expoConfig?.version ?? 'dev' });
const net = saved.wrap(fetch) as never;
export const api = createApi(BASE, extra.build ?? 1, getToken, net);
const acts = new Set<(path: string) => void>();
/** Told after every act the site took, with its page. */
export const onAct = (fn: (path: string) => void) => { acts.add(fn); };
/** Every site page and portal screen: GET /v/<path>, POST /v/<path>?act=<act> (src/server/mobile-views in the site). */
const client = createClient(BASE, extra.build ?? 1, 'x-ajar-build', getToken, net);
export const views: typeof client = {
  get: client.get,
  // an act that signs in or out answers with `session`: the new token, or null
  post: async <T,>(path: string, body: unknown = {}) => {
    const r = await client.post<T>(path, body);
    const data = r.ok ? (r.data as { session?: string | null }) : null;
    if (data && data.session !== undefined) { await setToken(data.session); sessionChanged(); }
    if (r.ok) for (const fn of acts) fn(path.replace(/^\/v(?=\/)/, ''));
    return r;
  }
};
/** A form with a picked file or photo, as multipart with the same token. */
export const upload = createUpload({ base: BASE, getToken, headers: () => BUILD });
/** Who was signed in last, for a start with no signal. Not a secret and not a right: the server checks every request. */
const ROLES = 'ajar.roles';
export const lastRoles = async (): Promise<string[]> => ((await SecureStore.getItemAsync(ROLES)) ?? '').split(',').filter(Boolean);
export const saveRoles = (r: string[]) => SecureStore.setItemAsync(ROLES, r.join(','));
export const platform: 'ios' | 'android' = Platform.OS === 'android' ? 'android' : 'ios';

/** Face ID or fingerprint unlock, when the member turned it on in Settings. */
export const biometricOn = async () => (await SecureStore.getItemAsync(LOCK)) === '1';
export async function setBiometric(on: boolean): Promise<boolean> {
  if (on) {
    const ok = (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
    if (!ok) return false;
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Turn on unlock for Ajar' });
    if (!r.success) return false;
  }
  await SecureStore.setItemAsync(LOCK, on ? '1' : '0');
  return true;
}
export async function unlock(): Promise<boolean> {
  if (!(await biometricOn())) return true;
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Ajar', fallbackLabel: 'Use passcode' });
  return r.success;
}
