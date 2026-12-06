import type { SiteSeo } from '@almash/kit/src/seo/config.ts';

const origin = (process.env.APP_URL ?? 'https://ajar.rent').replace(/\/$/, '');
export const SITE: SiteSeo = { origin, name: 'Ajar', titleSuffix: ' | Ajar', locale: 'en_CA', defaultImage: '/og?title=Rent%20anything%20from%20people%20nearby', logo: '/brand/ajar-mark.svg' };
export const TAGLINE = 'Ajar, from the Arabic for rent (إيجار): open the door to anything, for as long as you need it.';
export const OG_STYLE = { background: '#12322B', foreground: '#FBF6EC', accent: '#E8A33D', font: 'Arial, Helvetica, sans-serif' };
