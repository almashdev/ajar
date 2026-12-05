#!/usr/bin/env node
// Writes the two files every brand's phone app needs besides its code (REQ-068): the manual EAS build workflow and the
// owner's publish steps. Run in a brand repo: node scripts/native-app-scaffold.mjs [--force]
// Everything comes from apps/<brand>-native/app.json (name, id, domain) and the repo's env names, so the 8 brands cannot drift.
// Master copy: almashdev/almash packages/kit/bin/native-app-scaffold.mjs; brands keep a copy in scripts/.
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execSync } from 'node:child_process';

const force = process.argv.includes('--force');
const root = process.cwd();
const dir = readdirSync(join(root, 'apps')).find((n) => n.endsWith('-native'));
if (!dir) throw new Error('no apps/<brand>-native');
const app = JSON.parse(readFileSync(join(root, 'apps', dir, 'app.json'), 'utf8')).expo;
const name = app.name, id = app.ios.bundleIdentifier, slug = dir.replace(/-native$/, '');
const grep = (re) => { try { return execSync(`git grep -ho "${re}" -- src .env.example`, { cwd: root, encoding: 'utf8' }).split('\n')[0]; } catch { return ''; } };
const teamVar = grep('APP_APPLE_TEAM_ID') || 'APPLE_TEAM_ID';
const certVar = grep('APP_ANDROID_CERT_SHA256') || 'ANDROID_CERT_SHA256';
const norm = (f) => join('apps', dir, f).replace(/\\/g, '/');
const iconFiles = [app.icon, app.splash?.image, app.android?.adaptiveIcon?.foregroundImage, app.android?.adaptiveIcon?.backgroundImage].filter(Boolean).map(norm);
const legacy = existsSync(join(root, 'apps', slug, 'capacitor.config.ts'));
const put = (p, s) => { const f = join(root, p); if (existsSync(f) && !force) { console.log(`kept ${p}`); return; } mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); console.log(`wrote ${p}`); };

// Phone alerts need the Firebase (FCM) registration token on both phones. expo-notifications' device token is the raw APNs token
// on iPhone, which Firebase cannot send to, so the app uses @react-native-firebase/messaging (the same as CarmaCars). One standard file.
const appPath = join(root, 'apps', dir, 'app.json'), pkgPath = join(root, 'apps', dir, 'package.json');
const full = JSON.parse(readFileSync(appPath, 'utf8')); const e = full.expo;
e.ios.googleServicesFile ??= './GoogleService-Info.plist'; e.android.googleServicesFile ??= './google-services.json';
e.android.permissions = [...new Set([...(e.android.permissions ?? []), 'POST_NOTIFICATIONS'])];
const hasPlugin = (n) => (e.plugins ??= []).some((x) => (Array.isArray(x) ? x[0] : x) === n);
const front = ['@react-native-firebase/app', '@react-native-firebase/messaging'].filter((n) => !hasPlugin(n));
if (!hasPlugin('expo-build-properties')) front.push(['expo-build-properties', { ios: { useFrameworks: 'static' } }]);
if (!hasPlugin('expo-notifications')) front.push(['expo-notifications', { color: e.android?.adaptiveIcon?.backgroundColor ?? '#000000' }]);
e.plugins = [...front, ...e.plugins];
writeFileSync(appPath, JSON.stringify(full, null, 2) + '\n');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
Object.assign(pkg.dependencies, { '@react-native-firebase/app': '23.4.0', '@react-native-firebase/messaging': '23.4.0', 'expo-build-properties': '1.0.9' });
pkg.dependencies['expo-notifications'] ??= '0.32.12'; pkg.dependencies['expo-device'] ??= '8.0.9';
pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
const pushFile = join(root, 'apps', dir, 'src/push.ts');
const hasTest = /pushTest/.test(readFileSync(join(root, 'apps', dir, 'src/api.ts'), 'utf8'));
if (!existsSync(pushFile) || !readFileSync(pushFile, 'utf8').includes('@react-native-firebase/messaging')) {
  writeFileSync(pushFile, `import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import messaging from '@react-native-firebase/messaging';
import { api, platform } from './session';

// Phone alerts: the site sends through Firebase Cloud Messaging on both platforms (src/lib/push/fcm.ts; iPhone through
// APNs with the key in Firebase), so the app registers its FCM token, never the raw APNs one. The topics and quiet hours
// are the person's notification choices on the server. Standard file from the kit (packages/kit/bin/native-app-scaffold.mjs).
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }) });

async function fcmToken(): Promise<string> {
  if (platform === 'ios') await messaging().registerDeviceForRemoteMessages();
  return messaging().getToken();
}
const device = () => Device.modelName ?? 'Phone';

export async function turnOnAlerts(): Promise<{ ok: boolean; message: string }> {
  if (!Device.isDevice) return { ok: false, message: 'Alerts work on a phone, not a simulator.' };
  const cur = await Notifications.getPermissionsAsync();
  const p = cur.granted ? cur : await Notifications.requestPermissionsAsync();
  if (!p.granted) return { ok: false, message: 'Alerts are off for ${name} in your phone settings. Turn them on there, then try again.' };
  const r = await api.pushRegister(await fcmToken(), platform, device());
  if (!r.ok) return { ok: false, message: r.error };
${hasTest ? "  await api.pushTest();   // the first alert proves the road works end to end\n" : ''}  return { ok: true, message: 'Alerts are on for this phone.${hasTest ? ' A test alert is on its way.' : ''}' };
}
let stopRefresh: (() => void) | null = null;
/** Re-register on every start and whenever Firebase rotates the token, so alerts never stop silently. */
export async function refreshAlerts(): Promise<void> {
  const p = await Notifications.getPermissionsAsync();
  if (p.granted && Device.isDevice) await api.pushRegister(await fcmToken(), platform, device());
  stopRefresh?.();
  stopRefresh = messaging().onTokenRefresh((t) => { void api.pushRegister(t, platform, device()); });
}
export async function turnOffAlerts(): Promise<void> {
  const t = Device.isDevice ? await fcmToken().catch(() => null) : null;
  await api.pushRemove(t);
}
`);
  console.log('wrote src/push.ts (Firebase token)');
}

put('.github/workflows/apps-native.yml', `name: apps-native
# Manual store build of the native app (apps/${dir}) with EAS. Needs the GitHub secrets EXPO_TOKEN,
# GOOGLE_SERVICES_JSON and GOOGLE_SERVICE_INFO_PLIST (docs/apps/native-publish.md). It never runs on a push, so it costs no minutes by itself.
on:
  workflow_dispatch:
    inputs:
      platform: { description: 'ios, android or all', required: true, default: all, type: choice, options: [all, ios, android] }
jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    defaults: { run: { working-directory: apps/${dir} } }
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm, cache-dependency-path: apps/${dir}/package-lock.json }
      - run: npm ci --no-audit --no-fund
      - name: Firebase files
        env: { GJ: '\${{ secrets.GOOGLE_SERVICES_JSON }}', GP: '\${{ secrets.GOOGLE_SERVICE_INFO_PLIST }}' }
        run: |
          test -n "$GJ" && test -n "$GP" || { echo "Set GOOGLE_SERVICES_JSON and GOOGLE_SERVICE_INFO_PLIST first (docs/apps/native-publish.md)"; exit 1; }
          echo "$GJ" | base64 -d > google-services.json
          echo "$GP" | base64 -d > GoogleService-Info.plist
      - name: Build
        env: { EXPO_TOKEN: '\${{ secrets.EXPO_TOKEN }}' }
        run: npx eas-cli build --profile production --platform \${{ inputs.platform }} --non-interactive
`);

put('docs/apps/native-publish.md', `# ${name} app: publish steps

The app is \`apps/${dir}\` (Expo, React Native), bundle and package id \`${id}\`. It signs people in to the site's mobile API (\`${app.extra.apiBase.replace(/^https:\/\/[^/]+/, '')}\`) and receives phone alerts. CI type-checks it and runs its API client tests on every run (\`native\` job).${legacy ? `\nIt replaces the older Capacitor shell in \`apps/${slug}\` and its workflow \`apps.yml\`: do not build those for the stores. Delete them after the first Expo build is approved (owner's yes), but keep \`apps/${slug}/assets\`: the app's icons are read from there.` : ''}

## What Claude has built

- The app, its API client tests, the mobile API and phone alert registration.
- Phone alerts: each in-app notice is also a phone alert on every phone that turned alerts on, unless the person turned phones off for that topic. The words are the notice title only. Turning alerts on sends a test alert. Alerts leave the server from the minute tick through Firebase (\`FCM_SERVICE_ACCOUNT\`); without it the queue waits.
- Universal links and app links: \`/.well-known/apple-app-site-association\` and \`/.well-known/assetlinks.json\` answer 404 until the two values below are set, then serve the file.
- The manual EAS build workflow \`.github/workflows/apps-native.yml\`. Store listing words: \`docs/apps/store-listing.md\`.
- \`node scripts/check-native-app.mjs\` lists any gap in all of the above (CI runs it).

## What the owner does (accounts and keys)

Everything here is under Almash Corp, never another brand's account. Claude never types a password, a key or a code; paste secrets yourself. The company-wide steps (1, 2 and the Expo account) are done once for all brands; the Firebase and store records are per app.

1. **D-U-N-S number** for Almash Corp (free, about 5 business days). Skip if it exists.
2. **Apple Developer Program**, organisation, 99 USD a year (once for all brands). Then App Store Connect: make the app record \`${name}\`, bundle id \`${id}\`. Tell Claude the 10 character Team ID.
3. **Google Play Console**, organisation, 25 USD once (all brands). Make the app \`${name}\`, package \`${id}\`. After the first signed build, copy the app signing SHA-256 fingerprint (Play Console, Setup, App signing).
4. **Expo account** (free, once): make an access token (expo.dev, Account settings, Access tokens) and add it as the GitHub secret \`EXPO_TOKEN\` on this repository.
5. **Firebase** (console.firebase.google.com): make the project \`${slug}\` with the Android app \`${id}\` and the iPhone app \`${id}\`. Upload the Apple push key (Apple Developer, Keys, Apple Push Notifications) to Firebase, Project settings, Cloud Messaging. Download \`google-services.json\`, \`GoogleService-Info.plist\` and the service account JSON (Project settings, Service accounts, Generate new private key).
6. **Server env** (the Almash server's env file for ${slug}; paste yourself): \`FCM_SERVICE_ACCOUNT\` (the service account JSON on one line), \`${teamVar}\` (step 2), \`${certVar}\` (step 3, comma separated if several). The next deploy picks them up.
7. **GitHub secrets** for the build: the two Firebase files as \`GOOGLE_SERVICES_JSON\` and \`GOOGLE_SERVICE_INFO_PLIST\` (base64 of each file).

## Build and submit (Claude, once the steps above are done)

1. Replace the icon files (${iconFiles.map((f) => `\`${f}\``).join(', ')}) with the final artwork if it changed (icon 1024 pixels square, splash 2732).
2. Run the workflow \`apps-native\` (Actions, Run workflow, platform \`all\`). It runs \`eas build --profile production\`.
3. Submit: \`eas submit\` for each store, with the listing from \`docs/apps/store-listing.md\` and screenshots at 6.7 inch and 5.5 inch iPhone and a 7 inch tablet size for Android. Review notes: give the review team a test account (the owner makes it in Admin).
4. After approval, check on a real phone: sign in, turn alerts on (the test alert arrives), tap a link from an email (it opens the app), delete the account from Settings.
`);

// The older Capacitor shell's owner steps now point at the Expo app's steps, so nobody follows the wrong list.
const oldDoc = join(root, 'docs/apps/publish.md');
if (legacy && existsSync(oldDoc)) {
  const t = readFileSync(oldDoc, 'utf8');
  if (!t.includes('native-publish.md')) { writeFileSync(oldDoc, `> Superseded: the store app is the Expo app, \`apps/${dir}\`. Follow docs/apps/native-publish.md. This list is for the older Capacitor shell and is kept until the first Expo build is approved.\n\n${t}`); console.log('marked docs/apps/publish.md as superseded'); }
}
