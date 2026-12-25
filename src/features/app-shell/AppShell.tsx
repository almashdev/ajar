'use client';
import './app-shell.css';
import KitAppShell from '@almash/kit/native/AppShell';
import { signOutNow } from '@/server/actions/auth';
import { forgetFiles } from '@/features/uploads/leave';
import { registerPush } from '@/server/actions/push';
import { appPathOf } from '@/lib/native/shell';
import { UNLOCK_KEY } from './unlock';

// The store app's layer over the site: the kit's one app shell (@almash/kit/native/AppShell, REQ-078) with this brand's
// name, mark, buttons and actions. Loaded only inside the app (AppShellMount).
export default function AppShell() {
  return <KitAppShell appName="Ajar" androidTitle="Unlock Ajar" unlockKey={UNLOCK_KEY} appPathOf={appPathOf}
    mark={<img src="/brand/ajar-mark.svg" alt="" width={72} height={72} />}
    onPushToken={(token, platform) => void registerPush({ token, platform, device: 'Phone' })} signOut={async () => { await forgetFiles('member'); await signOutNow(); }}
    buttons={{ open: { className: 'btn btn--primary btn--sm amber sm' }, close: { className: 'btn btn--ghost btn--sm ghost sm' }, unlock: { className: 'btn btn--primary amber' } }} />;
}
