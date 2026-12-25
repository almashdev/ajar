import '@almash/kit/learn/learn.css';
import { DeckView } from '@almash/kit/learn/ui';
import { requireAdmin } from '@/server/staff';
import { LEARN } from '@/features/learn/server';
import { deck } from '@/content/deck';
import { investorNews } from '@/content/investor-news';

// The investor deck (Owner and Admin): slides from src/content/deck.ts, updates generated from docs/releases.
export const metadata = { title: 'Investor deck', robots: { index: false, follow: false } };
export default async function DeckPage() {
  await requireAdmin(LEARN.deck);
  return <DeckView deck={deck} updates={investorNews} />;
}
