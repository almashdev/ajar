// Builds the app for a browser, for the walk only: the store app is never a web page. Everything web-only
// (react-native-web, react-dom, the stubs) goes into a throwaway copy outside the repository.
//   node scripts/walk/build.mjs <port of the site> [work folder]
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), app = join(here, '..', '..');
const port = process.argv[2] ?? '3115', work = process.argv[3] ?? '/tmp/ajar-app-walk';
const w = join(work, 'apps', 'ajar-native');
mkdirSync(w, { recursive: true });
const stamp = join(work, 'lock.json'), lock = readFileSync(join(app, 'package-lock.json'), 'utf8');
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lock) {
  rmSync(join(w, 'node_modules'), { recursive: true, force: true });
  execFileSync('cp', ['-al', join(app, 'node_modules'), join(w, 'node_modules')]);
  cpSync(join(app, 'package.json'), join(w, 'package.json')); cpSync(join(app, 'package-lock.json'), join(w, 'package-lock.json'));
  execFileSync('npm', ['install', '--no-save', '--no-audit', '--no-fund', '--ignore-scripts', '--legacy-peer-deps', 'react-native-web@0.21.1', `react-dom@${JSON.parse(readFileSync(join(app, 'node_modules/react/package.json'), 'utf8')).version}`, '@expo/metro-runtime@6.1.2'], { cwd: w, stdio: 'inherit' });
  writeFileSync(stamp, lock);
}
for (const f of ['src', 'App.tsx', 'index.ts', 'tsconfig.json', 'package.json']) { rmSync(join(w, f), { recursive: true, force: true }); cpSync(join(app, f), join(w, f), { recursive: true }); }
cpSync(join(app, '..', 'ajar', 'assets'), join(work, 'apps', 'ajar', 'assets'), { recursive: true });
cpSync(join(here, 'stubs'), join(w, 'stubs'), { recursive: true }); cpSync(join(here, 'metro.config.js'), join(w, 'metro.config.js'));
const cfg = JSON.parse(readFileSync(join(app, 'app.json'), 'utf8'));
delete cfg.expo.ios.googleServicesFile; delete cfg.expo.android.googleServicesFile;
cfg.expo.plugins = []; cfg.expo.web = { bundler: 'metro', output: 'single' };
cfg.expo.extra.apiBase = `http://127.0.0.1:${Number(port) + 100}/api/m/v1`;
writeFileSync(join(w, 'app.json'), JSON.stringify(cfg, null, 2));
execFileSync('npx', ['expo', 'export', '--platform', 'web', '--clear', '--output-dir', join(work, 'dist')], { cwd: w, stdio: 'inherit', env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' } });
