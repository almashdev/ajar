import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerProblems } from '@almash/kit/src/answers/index.ts';
import { answerList, type AnswerFacts } from './list.ts';

const site = { name: 'Ajar', titleSuffix: ' | Ajar' };
const fees = { renterFee: 10, commission: 10, expiryHours: 48, refundHours: 48, kinds: 20, shops: 4306, towns: 455 };
const full: AnswerFacts = { ...fees, near: { lens: 220, tent: 1867, table: 1512, camp: 148, projector: 300, carpet: 39 }, day: { 'pressure-washer': 18, 'party-tent': 48, 'folding-table': 6, tent: 20, projector: 28, 'carpet-cleaner': 21, 'paddle-board': 27 } };

test('fifteen answers, whole with every figure and with none (almash REQ-152)', () => {
  for (const f of [full, { ...fees, near: {}, day: {}, shops: 0, towns: 0 }]) {
    const list = answerList(f);
    assert.equal(list.length, 15);
    assert.deepEqual(answerProblems(site, list), []);
    assert.doesNotMatch(JSON.stringify(list), /undefined|NaN|\$0\b/);
  }
});
test('what an owner keeps is the estimate less the commission', () => assert.match(JSON.stringify(answerList(full)), /leaves about \$97 a month/));
