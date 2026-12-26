import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatAsk } from './ask.ts';

const towns = [{ id: 'toronto', name: 'Toronto' }, { id: 'st-catharines', name: 'St. Catharines' }, { id: 'york', name: 'York' }, { id: 'north-york', name: 'North York' }];
test('REQ-136: the chat looks for the item, in the town that was named', () => {
  assert.deepEqual(chatAsk('do you have a party tent in St Catharines?', towns), { q: 'party tent', place: 'st-catharines' });
  assert.deepEqual(chatAsk('drills in north york', towns), { q: 'drill', place: 'north-york' });
  assert.deepEqual(chatAsk('What can I rent?', towns), {});
  assert.equal(chatAsk('how does it work', towns), null);
});
