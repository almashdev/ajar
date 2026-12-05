#!/usr/bin/env node
// Phone app contract check (REQ-068, the same list for every Almash brand). Run in a brand repo: node scripts/check-native-app.mjs
// Reads files only, no install. Exit 1 lists every gap. Master copy: almashdev/almash packages/kit/bin/native-app-check.mjs;
// brands keep a copy in scripts/check-native-app.mjs (re-copy when this file changes).
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const fails = [];
const need = (ok, msg) => { if (!ok) fails.push(msg); };
const rd = (p) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : '');
const walk = (dir) => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)).flatMap((n) => { const p = join(dir, n); return statSync(join(root, p)).isDirectory() ? walk(p) : [p]; }) : []);

const nativeDir = existsSync(join(root, 'apps')) ? readdirSync(join(root, 'apps')).find((n) => n.endsWith('-native')) : undefined;
need(!!nativeDir, 'apps/<brand>-native (the Expo app) is missing');
if (nativeDir) {
  const base = `apps/${nativeDir}`;
  let app = {};
  try { app = JSON.parse(rd(`${base}/app.json`)).expo ?? {}; } catch { need(false, `${base}/app.json does not parse`); }
  const ios = app.ios?.bundleIdentifier, and = app.android?.package;
  need(!!ios && ios === and, `${base}/app.json: iOS bundle id and Android package must be one value (${ios} / ${and})`);
  need(!!app.scheme, `${base}/app.json: scheme missing`);
  need(!!app.icon && !!app.splash?.image && !!app.android?.adaptiveIcon?.foregroundImage, `${base}/app.json: icon, splash and adaptive icon must all be set`);
  for (const f of [app.icon, app.android?.adaptiveIcon?.foregroundImage, app.splash?.image].filter(Boolean)) need(existsSync(join(root, base, f)), `${base}: ${f} (icon or splash) does not exist`);
  const host = (app.ios?.associatedDomains?.[0] ?? '').replace(/^applinks:/, '');
  const ah = app.android?.intentFilters?.[0]?.data?.[0]?.host;
  need(!!host && host === ah, `${base}/app.json: iOS associated domain and Android intent host must match (${host} / ${ah})`);
  need(String(app.extra?.apiBase ?? '').startsWith(`https://${host}/api/`), `${base}/app.json: extra.apiBase must be https://${host}/api/...`);
  need(app.ios?.googleServicesFile && app.android?.googleServicesFile, `${base}/app.json: Firebase files (googleServicesFile) not set for both platforms`);
  need((app.plugins ?? []).some((p) => (Array.isArray(p) ? p[0] : p) === 'expo-notifications'), `${base}/app.json: expo-notifications plugin missing`);
  const pkg = JSON.parse(rd(`${base}/package.json`) || '{}');
  need(['@react-native-firebase/app', '@react-native-firebase/messaging'].every((n) => pkg.dependencies?.[n] && (app.plugins ?? []).some((x) => (Array.isArray(x) ? x[0] : x) === n)), `${base}: @react-native-firebase/app and messaging must be dependencies and plugins`);
  need(!!pkg.scripts?.test && !!pkg.scripts?.typecheck, `${base}/package.json: needs typecheck and test scripts`);
  const push = rd(`${base}/src/push.ts`);
  need(/@react-native-firebase\/messaging/.test(push) && !/getDevicePushTokenAsync|getExpoPushTokenAsync/.test(push), `${base}/src/push.ts: must register the Firebase (FCM) token with @react-native-firebase/messaging (the raw APNs token cannot be sent to)`);
  need(existsSync(join(root, base, 'package-lock.json')), `${base}: package-lock.json missing`);
  const ci = rd('.github/workflows/ci.yml');
  need(new RegExp(`working-directory: apps/${nativeDir}`).test(ci), 'ci.yml: no native job for the app (type check and API tests)');
  const idCap = (rd(`apps/${nativeDir.replace(/-native$/, '')}/capacitor.config.ts`).match(/appId: '([^']+)'/) ?? [])[1];
  need(!idCap || idCap === ios, `capacitor config appId (${idCap}) differs from the Expo bundle id (${ios})`);
  const pub = rd('docs/apps/publish.md');
  need([rd('docs/apps/native-publish.md'), pub].some((t) => t.includes(ios ?? '\0') && /EXPO_TOKEN/.test(t)), 'docs/apps/native-publish.md (owner steps for the Expo app) missing or does not name the bundle id');
  need(existsSync(join(root, 'docs/apps/store-listing.md')), 'docs/apps/store-listing.md missing');
  need(/EXPO_TOKEN/.test(rd('.github/workflows/apps-native.yml') + rd('.github/workflows/apps.yml')), '.github/workflows/apps-native.yml (EAS build workflow with EXPO_TOKEN) missing');
}
const src = walk('src').filter((f) => /\.(ts|tsx)$/.test(f));
const has = (re) => src.some((f) => re.test(rd(f)));
need(src.some((f) => /assetlinks|app-links.android/i.test(f)) && src.some((f) => /apple-app-site-association|app-links.apple/.test(f)), 'src: app link files (Apple association and Android assetlinks) not served');
need(src.some((f) => /push\/fcm\.ts$/.test(f)), 'src/lib/push/fcm.ts (Firebase sender) missing');
need(has(/sendFcm/) && has(/push_due/), 'src: no job sends due alerts (sendFcm with push_due)');
const mig = walk('db/migrations').map(rd).join('\n');
need(/create table [\w.]*(push_device|native_push)\b/i.test(mig) && (/create table [\w.]*push_outbox/i.test(mig) || /create function [\w.]*push_due/i.test(mig)), 'db/migrations: phone device table and the alert queue (push_outbox or push_due) missing');
if (fails.length) { console.error(`native app check: ${fails.length} gap(s)\n- ${fails.join('\n- ')}`); process.exit(1); }
console.log('native app check: ok');
