import Link from 'next/link';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { faq as faqLd } from '@almash/kit/src/seo/jsonld.ts';
import { SITE } from '@/lib/site-seo';
import { Page } from '@/features/site/Page';
import { faqItems } from '@/server/faq';

export const generateMetadata = () => pageMeta(SITE, { title: 'Ajar questions and answers', description: 'Answers about renting and listing on Ajar: fees, deposits, requests, privacy, pickup and what happens when plans change.', path: '/faq' });
export default async function Faq() {
  const items = await faqItems();
  return (
    <Page title="Questions and answers" path="/faq" nodes={[faqLd(items)]} lead="The short answers. For anything else, the team is one message away.">
      {items.map((x) => <div key={x.question}><h2>{x.question}</h2><p>{x.answer}</p></div>)}
      <p>Looking for something to rent? See our <Link href="/answers">answers about renting near you</Link>.</p>
      <p><Link className="btn btn--ghost ghost" href="/contact">Ask the team a question</Link></p>
    </Page>
  );
}
