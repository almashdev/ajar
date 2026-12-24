import { test } from 'node:test';
import assert from 'node:assert/strict';
import { investorFeed } from '@almash/kit/investor';
import { investorNews } from './investor-news.ts';

test('investor news: every line passes the investor filter, and none is written for the build team', () => {
  const feed = investorFeed(investorNews);
  assert.equal(feed.length, investorNews.length);
  for (const n of investorNews) assert.deepEqual(feed.find((f) => f.id === n.id)?.points, n.points, n.id);
  assert.doesNotMatch(JSON.stringify(investorNews), /docs\/|\.md\b|\bkit\b|\bport\b|Yo!Rent|reference platform|deployed/i);
});
