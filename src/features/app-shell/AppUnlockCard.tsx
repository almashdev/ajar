'use client';
import { AppUnlockCard as KitAppUnlockCard } from '@almash/kit/native/AppUnlockCard';
import { UNLOCK_KEY } from './unlock';

// Face ID or fingerprint unlock on the profile, in the store app only: the kit's one card (REQ-078) in this brand's style.
export function AppUnlockCard() {
  return <KitAppUnlockCard appName="Ajar" androidTitle="Unlock Ajar" unlockKey={UNLOCK_KEY} classes={{ section: 'card', label: 'check', text: 'small muted', msg: 'small muted' }} />;
}
