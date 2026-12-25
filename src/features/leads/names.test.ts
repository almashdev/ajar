import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORM_WORDS, finishPath, LEAD_FORMS } from './names.ts';

test('the link to finish a form stays on this site', () => {
  assert.equal(finishPath('rent_request', '/listing/tent-1'), '/listing/tent-1');
  assert.equal(finishPath('signup', '/listing/tent-1'), '/create-account');
  assert.equal(finishPath('contact', '//example.test'), '/contact');
  assert.equal(finishPath('lister', null), '/list-your-items');
});
test('a shop gets no email about a claim it did not send, and every form has a name', () => {
  assert.equal(LEAD_FORMS.shop_claim!.finish, false);
  for (const k of Object.keys(LEAD_FORMS)) assert.ok(FORM_WORDS[k]);
});
