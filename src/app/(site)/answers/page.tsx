import '@almash/kit/answers/answers.css';
import { AnswerList } from '@almash/kit/answers/view';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { Page } from '@/features/site/Page';
import { SITE } from '@/lib/site-seo';
import { answers } from '@/server/answers';

export const generateMetadata = () => pageMeta(SITE, { title: 'Where to rent things near you: answers', description: 'Where to rent a lens, a tent, a projector, camping gear or a pressure washer near Toronto, what a day costs, and how to earn from what you own.', path: '/answers' });

export default async function Answers() {
  return <Page title="Answers about renting near you" path="/answers" lead="What people ask before they rent, or rent out, with the figures of today."><AnswerList all={await answers()} /></Page>;
}
