import '@almash/kit/answers/answers.css';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { answerBySlug, answerNodes, answerPath } from '@almash/kit/src/answers/index.ts';
import { AnswerBody } from '@almash/kit/answers/view';
import { pageMeta } from '@almash/kit/src/seo/meta.ts';
import { Page } from '@/features/site/Page';
import { SITE } from '@/lib/site-seo';
import { answers } from '@/server/answers';

type P = { params: Promise<{ slug: string }> };
const read = cache(answers);

export async function generateMetadata({ params }: P) {
  const a = answerBySlug(await read(), (await params).slug) ?? notFound();
  return pageMeta(SITE, { title: a.title, description: a.description, path: answerPath(a) });
}

export default async function Answer({ params }: P) {
  const all = await read(), a = answerBySlug(all, (await params).slug) ?? notFound();
  return <Page title={a.question} path={answerPath(a)} parent={['Answers', '/answers']} nodes={answerNodes(SITE, a).slice(1)}><AnswerBody page={a} all={all} button="btn btn--primary amber" /></Page>;
}
