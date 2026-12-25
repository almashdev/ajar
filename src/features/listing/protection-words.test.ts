import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectionLines } from './protection-words.ts';
test('it reads the deposit and the times it is given', () => {
  const t = protectionLines({ deposit: '$200', returnHours: 24, answerDays: 5, holdDays: 14 }).join(' ');
  assert.match(t, /\$200/); assert.match(t, /24 hours/); assert.match(t, /5 days/); assert.match(t, /14 days/);
});
test('it never promises insurance or cover', () => {
  for (const deposit of ['$200', null]) {
    const t = protectionLines({ deposit, returnHours: 48, answerDays: 3, holdDays: 30 }).join(' ');
    assert.match(t, /This is not insurance/); assert.doesNotMatch(t.replace('This is not insurance', ''), /insur|cover(ed|age)|guarantee|protected/i);
  }
  assert.match(protectionLines({ deposit: null, returnHours: 48, answerDays: 3, holdDays: 30 })[0]!, /no deposit hold/);
});
