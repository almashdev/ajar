import { StaleBuildListener } from '@/lib/client-error/Recover';
import type { Metadata, Viewport } from 'next';
import '@almash/kit/ui/tokens.css';
import './ajar.css';
import { headers } from 'next/headers';
import { SITE } from '@/lib/site-seo';
import { SHELL_MARK_SCRIPT } from '@/lib/native/shell';
import { AppShellMount } from '@/features/app-shell/AppShellMount';
import { DomGuard } from '@/lib/client-error/DomGuard'
import { searchVerification } from '@almash/kit/seo/verification.ts'

export const metadata: Metadata = {
  metadataBase: new URL(SITE.origin), verification: searchVerification(process.env),
  title: { default: 'Ajar: rent anything from people nearby', template: '%s' },
  description: 'Ajar is a peer-to-peer marketplace to rent tools, cameras, camping gear, party supplies and more from people near you in the Greater Toronto Area.',
  applicationName: 'Ajar'
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#12322B' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en-CA">
      <head><DomGuard />{/* inside the store app: mark <html> before the first paint, so web-only parts never flash */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: SHELL_MARK_SCRIPT }} /></head>
      <body>
        <StaleBuildListener />
        <a className="skip" href="#main">Skip to the content</a>
        {children}
        <AppShellMount />
      </body>
    </html>
  );
}
