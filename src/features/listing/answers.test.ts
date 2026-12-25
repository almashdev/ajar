import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerWords } from './answers.ts';
test('nothing is said without real answers', () => assert.deepEqual(answerWords({ response_minutes: null, accept_percent: null }), []));
test('a time and a rate in plain words', () => assert.deepEqual(answerWords({ response_minutes: 45, accept_percent: 80 }), ['Usually answers within an hour', 'Accepts 80% of requests']));
test('a very slow answer time is not shown', () => assert.deepEqual(answerWords({ response_minutes: 9000, accept_percent: 0 }), ['Accepts 0% of requests']));
