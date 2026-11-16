import type { MetadataRoute } from 'next';

// The installable site (row 121): a home-screen app with Ajar's name, colours and icon. The native apps are separate
// (Capacitor, apps/ajar); this covers every browser that can install a site.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Ajar: rent anything near you', short_name: 'Ajar', description: 'Rent what you need from people nearby, and earn from what you own.',
    id: '/', start_url: '/?source=app', scope: '/', display: 'standalone', orientation: 'portrait', background_color: '#FBF6EC', theme_color: '#12322B', lang: 'en-CA', categories: ['shopping', 'lifestyle'],
    icons: [{ src: '/brand/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }, { src: '/brand/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }],
    shortcuts: [{ name: 'Search on a map', url: '/search' }, { name: 'My account', url: '/account' }]
  };
}
