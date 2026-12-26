import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minutesWord, offerWord, STATE, STEP, stepWord, TO_ME } from './leads.ts';
import { inviteBlock } from './staff.ts';

const STATUSES = ['waiting', 'talking', 'answered', 'passed', 'declined', 'taken', 'stopped'];
test('every status of an ask has words on both sides', () => { for (const s of STATUSES) { assert.ok(STEP[s], s); assert.ok(TO_ME[s], s); } });
test('the steps and states say where a request stands, nothing about how it is handled (REQ-052)', () => {
  assert.equal(stepWord({ status: 'waiting' }), 'Waiting');
  assert.doesNotMatch([...Object.values(STEP), ...Object.values(STATE)].join(' '), /asked|asking|team|contacts/i);
});
