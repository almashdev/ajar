// Face ID and fingerprint unlock in the store app: the switch is kept on the phone (the app's own store, Capacitor
// Preferences), never on the server, so it belongs to this phone only. The shell, the account card and
// the unit tests share it.

/** The phone's own setting: '1' when unlock is on. */
export const UNLOCK_KEY = 'ajar.unlock';
export { UNLOCK_AFTER_MS, lockDue } from '@almash/kit/native/shell';
