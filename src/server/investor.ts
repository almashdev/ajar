import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { investorCookie, investorFeed, investorLibrary, investorMe, investorNoticesRead, type FeedItem, type InvestorDeps, type InvestorMe, type Library } from '@almash/kit/investor';
import type { DeckUpdate } from '@almash/kit/learn';
import { repo } from '@/lib/db/repo';
import { appUrl, env, isProd, required, SLUG } from '@/lib/env';
import { BRAND, FOREIGN_MARKS } from '@/emails/brand';
import { requireAdmin } from '@/server/staff';
import { appCall } from '@/server/app-context';
import updates from '@/content/deck-updates.json';

// The investor portal (kit investor; reference platform release 50, 4300 and 4301; migration 0081): Ajar's own
// documents and release notes only. The database decides everything through app.investor(p_name, p).
export const BUSINESS = BRAND.name;
let deps: InvestorDeps | null = null;
export function investorDeps(): InvestorDeps {
  deps ??= {
    slug: SLUG, base: '/investor', secure: isProd() || appUrl().startsWith('https://'),
    fileSecret: env('FILE_LINK_SECRET') ?? required('SESSION_SECRET'),
    brand: { name: BRAND.name, origin: appUrl(), accent: BRAND.colors.ink, accentText: '#ffffff', logoUrl: `${appUrl()}/brand/ajar-wordmark.png`, footer: BRAND.legal, contactEmail: `investors@${BRAND.domain}` },
    call: async <T,>(name: string, p: Record<string, unknown>) => (await repo()).rpc<T>('investor', { p_name: name, p }, { schema: 'app', context: { investor: name } })
  };
  return deps;
}
export const currentInvestor = cache(async (): Promise<{ me: InvestorMe; cookie: string } | null> => {
  const app = appCall();
  const cookie = app ? app.investor : (await cookies()).get(investorCookie(investorDeps()))?.value ?? null;
  const me = await investorMe(investorDeps(), cookie);
  return me && cookie ? { me, cookie } : null;
});
export async function requireInvestor(): Promise<{ me: InvestorMe; cookie: string }> {
  const s = await currentInvestor();
  if (!s) redirect('/investor/sign-in');
  return s;
}
export const readLibrary = (cookie: string): Promise<Library> => investorLibrary(investorDeps(), cookie);
export const markNoticesRead = (cookie: string): Promise<void> => investorNoticesRead(investorDeps(), cookie);
export const investorFeedItems = (): FeedItem[] => investorFeed(updates as DeckUpdate[], { brands: FOREIGN_MARKS.filter((m) => !m.startsWith('#')) });
export async function requireInvestorAdmin(): Promise<string> { return (await requireAdmin('/admin/investors')).id; }
