import { ImageResponse } from 'next/og';
import { ogHandler } from '@almash/kit/src/seo/og.ts';
import { OG_STYLE } from '@/lib/site-seo';

// The share image, drawn from a title in the Ajar colours.
export const GET = ogHandler({ ImageResponse, brand: 'Ajar', style: OG_STYLE, logo: { file: 'brand/ajar-mark.svg', width: 96, height: 96, name: true } });
