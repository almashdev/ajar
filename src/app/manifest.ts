import type { MetadataRoute } from 'next';
import { currentStore } from '@/server/store';
import { media } from '@/server/site';

// The installable site (row 121): a home-screen app. On Ajar's own address it carries Ajar's name, colours and icon;
// on a lister's store address it carries the store's own name, colour and logo, and never names Ajar (owner rule).
// The native apps are separate.
export const dynamic = 'force-dynamic';
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const store = await currentStore().catch(() => null);
  if (store) {
    return {
      name: store.name.slice(0, 60), short_name: store.name.slice(0, 12), description: (store.tagline || `Rent from ${store.name}`).slice(0, 160),
      id: '/', start_url: '/?source=app', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#FFFFFF', theme_color: /^#[0-9a-fA-F]{6}$/.test(store.color) ? store.color : '#12322B', lang: 'en-CA', categories: ['shopping'],
      icons: store.logo ? [{ src: media(store.logo), sizes: 'any', type: store.logo.endsWith('.png') ? 'image/png' : 'image/jpeg', purpose: 'any' }] : [],
      shortcuts: [{ name: 'My rentals', url: '/account' }]
    };
  }
  return {
    name: 'Ajar: rent anything near you', short_name: 'Ajar', description: 'Rent what you need from people nearby, and earn from what you own.',
    id: '/', start_url: '/?source=app', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#FBF6EC', theme_color: '#12322B', lang: 'en-CA', categories: ['shopping', 'lifestyle'],
    icons: [{ src: '/brand/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: '/brand/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }],
    shortcuts: [{ name: 'Search on a map', url: '/search' }, { name: 'My account', url: '/account' }]
  };
}
