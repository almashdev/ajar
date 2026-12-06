import { ogHandler } from '@almash/kit/src/seo/og.ts';
import { OG_STYLE } from '@/lib/site-seo';

// The share image, drawn from a title in the Ajar colours.
export const GET = ogHandler({ brand: 'Ajar', style: OG_STYLE });
