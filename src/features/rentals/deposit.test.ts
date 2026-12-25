import test from 'node:test';
import assert from 'node:assert/strict';
import { holdButtons, holdWords, waitLine, type Hold } from './deposit.ts';

const h = (x: Partial<Hold>): Hold => ({ amount_cents: 20000, refused: false, has_card: true, card_last4: '4242', by_hand: false, tries: 0, state: 'needed', ...x });
test('a refused hold offers the same card and another one', () => {
  assert.match(holdWords(h({ refused: true }), 'CAD'), /refused the hold of \$200.* ending in 4242.*use another card/);
  assert.deepEqual(holdButtons(h({ refused: true })), { same: true, other: true });
});
test('with no card on file only another card can be used', () => {
  assert.deepEqual(holdButtons(h({ has_card: false, card_last4: null })), { same: false, other: true });
  assert.match(holdWords(h({ has_card: false, card_last4: null }), 'CAD'), /no card for it/);
});
test('nothing to press while it is placed by itself, or once it is held', () => {
  for (const state of ['later', 'soon', 'done'] as const) assert.deepEqual(holdButtons(h({ state })), { same: false, other: false });
  assert.match(holdWords(h({ state: 'done' }), 'CAD'), /never a charge/);
  assert.equal(holdButtons(h({ state: 'later', has_card: false })).other, true);
});
test('a reason to wait reads as one line', () => {
  assert.equal(waitLine({ kind: 'owed', label: 'A monthly payment is not paid' }), 'A monthly payment is not paid');
  assert.match(waitLine({ kind: 'message', label: 'The lister wrote about damage', text: 'scratched', source: 'x' }), /^The lister wrote about damage: scratched$/);
});
