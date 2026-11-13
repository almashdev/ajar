import type { Metadata, Viewport } from 'next';
import '@almash/kit/ui/tokens.css';
import './ajar.css';
import { SITE } from '@/lib/site-seo';

export const metadata: Metadata = {
  metadataBase: new URL(SITE.origin),
  title: { default: 'Ajar: rent anything from people nearby', template: '%s' },
  description: 'Ajar is a peer-to-peer marketplace to rent tools, cameras, camping gear, party supplies and more from people near you in the Greater Toronto Area.',
  applicationName: 'Ajar'
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#12322B' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-CA">
      <body>
        <a className="skip" href="#main">Skip to the content</a>
        {children}
      </body>
    </html>
  );
}
