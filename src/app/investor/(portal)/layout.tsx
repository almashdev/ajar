import '@almash/kit/learn/learn.css';
import '@almash/kit/investor/investor.css';
import { requireInvestor } from '@/server/investor';

// The investor portal: the session is checked here, above every page and before anything streams (no loading.tsx).
export const metadata = { title: 'Investor portal', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';
export default async function InvestorLayout({ children }: { children: React.ReactNode }) {
  await requireInvestor();
  return children;
}
