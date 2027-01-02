import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heatOf, hottest, type Warm } from './heat.ts';

const NOW = Date.parse('2027-01-02T15:00:00Z'), ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const lead = (x: Partial<Warm> & { id?: string }) => ({ id: '', created_at: ago(5), status: 'new', source: 'website', form: 'contact', phone: null, message: 'Hello', follow_up_at: null, last_contact_at: null, ...x });

test('the hottest lead comes first, with the reason', () => {
  const rows = [lead({ id: 'game', created_at: ago(0.2), source: 'website', form: 'game', message: null }), lead({ id: 'answered', status: 'contacted', last_contact_at: ago(2) }), lead({ id: 'old', created_at: ago(24 * 20) }),
    lead({ id: 'due', status: 'contacted', last_contact_at: ago(40), follow_up_at: ago(1), phone: '+15550100100' }), lead({ id: 'call', source: 'missed_call', message: null, phone: '+15550100101', created_at: ago(0.5) })];
  assert.deepEqual(hottest(rows, '', NOW).map((l) => l.id), ['call', 'due', 'game', 'old', 'answered']);
  assert.deepEqual(hottest(rows, 'new', NOW).map((l) => l.id), rows.map((l) => l.id), 'another order is left as it came');
  assert.deepEqual(heatOf(rows[4]!, NOW), { score: 65, level: 'hot', why: ['Just came in', 'Called us', 'Left a phone number'] });
  assert.equal(heatOf(rows[1]!, NOW).level, 'cool');
});
test('closed leads have no heat, so they stay newest first', () => {
  const rows = [lead({ id: 'b', status: 'won', created_at: ago(1) }), lead({ id: 'a', status: 'lost', phone: '+15550100102', created_at: ago(9) })];
  assert.deepEqual(hottest(rows, '', NOW).map((l) => [l.id, l.heat.score]), [['b', 0], ['a', 0]]);
});
