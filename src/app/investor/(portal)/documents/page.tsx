import { InvestorDocuments, InvestorFrame } from '@almash/kit/investor/ui';
import { BUSINESS, readLibrary, requireInvestor } from '@/server/investor';

export const metadata = { title: 'Documents', robots: { index: false, follow: false } };
export default async function InvestorDocumentsPage() {
  const { me, cookie } = await requireInvestor();
  return <InvestorFrame business={BUSINESS} me={me} current="documents"><InvestorDocuments library={await readLibrary(cookie)} /></InvestorFrame>;
}
