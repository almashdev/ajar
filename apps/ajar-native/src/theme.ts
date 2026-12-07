// Ajar's brand tokens for the app, the same values as the site's src/app/ajar.css. Everything else (motion, spacing,
// type, components) comes from @almash/kit/native-app.
import type { BrandTheme } from '@almash/kit/native-app/theme';

export const theme: BrandTheme = {
  name: 'Ajar',
  light: { ink: '#12322B', ink2: '#1E4A40', bg: '#FBF6EC', card: '#FFFFFF', surface: '#F3ECDD', text: '#1F2A27', text2: '#55625E', line: 'rgba(18,50,43,0.13)', accent: '#E8A33D', accentInk: '#8A5A0B', ok: '#1E6B4A', warn: '#A14A00', bad: '#A3271D', onInk: '#FFFFFF' },
  dark: { ink: '#7FC8B4', ink2: '#9AD6C4', bg: '#0F1A17', card: '#17241F', surface: '#1F2F29', text: '#ECF2EF', text2: '#A9B8B2', line: 'rgba(236,242,239,0.14)', accent: '#E8A33D', accentInk: '#F3C77E', ok: '#6FCF9F', warn: '#F0A060', bad: '#F08A80', onInk: '#0F1A17' }
};
export { HIT, motion, radius, space, type } from '@almash/kit/native-app/theme';
