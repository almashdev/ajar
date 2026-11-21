// Ajar's design tokens for the app, the same values as the site's src/app/ajar.css (ink, paper, amber; motion 120,
// 200 and 240 ms with ease-in-out; alpha borders; 44 pt targets). Dark mode shows depth with lighter surfaces.
export const light = { ink: '#12322B', ink2: '#1E4A40', bg: '#FBF6EC', card: '#FFFFFF', surface: '#F3ECDD', text: '#1F2A27', text2: '#55625E', line: 'rgba(18,50,43,0.13)', amber: '#E8A33D', amberInk: '#8A5A0B', ok: '#1E6B4A', warn: '#A14A00', bad: '#A3271D', onInk: '#FFFFFF' };
export const dark: typeof light = { ink: '#7FC8B4', ink2: '#9AD6C4', bg: '#0F1A17', card: '#17241F', surface: '#1F2F29', text: '#ECF2EF', text2: '#A9B8B2', line: 'rgba(236,242,239,0.14)', amber: '#E8A33D', amberInk: '#F3C77E', ok: '#6FCF9F', warn: '#F0A060', bad: '#F08A80', onInk: '#0F1A17' };
export type Colors = typeof light;
export const motion = { t1: 120, t2: 200, t3: 240, stagger: 40 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24 } as const;
export const radius = { outer: 16, pad: 6, get inner() { return this.outer - this.pad; } };
export const HIT = 44;
/** Text sizes; inputs are 16 or more so iOS never zooms. */
export const type = { small: 13, body: 16, input: 16, h2: 20, h1: 26 } as const;
