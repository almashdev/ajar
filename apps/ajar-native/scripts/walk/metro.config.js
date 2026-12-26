// The walk's own bundler settings (scripts/walk/build.mjs copies this beside a throwaway copy of the app).
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');
const config = getDefaultConfig(__dirname);
const stub = (f) => path.join(__dirname, 'stubs', f);
const map = { 'expo-audio': 'audio.js', 'expo-secure-store': 'secure-store.js', '@react-native-firebase/messaging': 'messaging.js', 'expo-notifications': 'notifications.js', 'expo-file-system': 'file-system.js', 'expo-file-system/legacy': 'file-system-legacy.js', '@react-native/assets-registry/registry': 'assets-registry.js' };
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (map[name]) return { type: 'sourceFile', filePath: stub(map[name]) };
  if (platform === 'web' && /(^|\/)exports\/Alert(\/index)?$/.test(name)) return { type: 'sourceFile', filePath: stub('alert.js') };
  return ctx.resolveRequest(ctx, name, platform);
};
module.exports = config;
