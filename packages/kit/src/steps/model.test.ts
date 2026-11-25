import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionWords, fillScript, progressWords, waitsOn, type Stage } from './model.ts';

const stage = (o: Partial<Stage>): Stage => ({ code: 'sign', label: 'Agreement signed', state: 'current', actor: 'owner', owner_action: 'Sign the agreement', staff_action: 'Remind them to sign',
  bring: null, where: null, expected: '5 minutes', call_script: 'Hi {{first_name}}', items: [], href: null, blockers: [], override: null, ...o });

test('whose turn, in each viewer\'s words', () => {
  assert.equal(waitsOn('owner', 'owner', 'BOOOK'), 'Your turn');
  assert.equal(waitsOn('ops', 'owner', 'BOOOK'), 'With BOOOK');
  assert.equal(waitsOn('owner', 'staff', 'BOOOK'), 'Waiting on the owner');
  assert.equal(waitsOn('sales', 'staff', 'BOOOK'), 'Waiting on Sales');
  assert.equal(waitsOn(null, 'staff', 'BOOOK'), 'Every step is done');
});
test('the one action of the current stage', () => {
  assert.equal(actionWords(stage({}), 'owner'), 'Sign the agreement');
  assert.equal(actionWords(stage({}), 'staff'), 'Help: Remind them to sign');
  assert.equal(actionWords(stage({ actor: 'sales', staff_action: 'Send the agreement' }), 'staff'), 'Send the agreement');
  assert.equal(actionWords(stage({ state: 'done' }), 'owner'), null);
});
test('call scripts and progress', () => {
  assert.equal(fillScript('Hi {{first_name}}, about {{place}} {{x}}', { first_name: 'Olive', place: 'Maple house' }), 'Hi Olive, about Maple house {{x}}');
  assert.equal(progressWords({ done: 3, total: 6 }), '3 of 6 steps done');
});
