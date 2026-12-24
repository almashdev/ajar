import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicAddress, publicUrl } from './public-address.ts';

test('only addresses on the public internet are read', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:db8::1', 'nonsense'])
    assert.equal(publicAddress(ip), false, ip);
  for (const ip of ['93.184.215.14', '172.15.0.1', '172.32.0.1', '2606:4700::1111']) assert.equal(publicAddress(ip), true, ip);
});
test('only https on its usual port with a real host name', () => {
  for (const u of ['http://calendar.example.com/a.ics', 'https://127.0.0.1/a.ics', 'https://2130706433/a.ics', 'https://0x7f.1/a.ics', 'https://[::1]/a.ics', 'https://localhost/a.ics', 'https://localhost./a', 'https://db.internal/a', 'https://a.example.test:8443/a', 'https://u:p@a.example.test/a', 'file:///etc/passwd', 'x'])
    assert.equal(publicUrl(u), null, u);
  assert.equal(publicUrl('https://calendar.example.com/a.ics?x=1')?.host, 'calendar.example.com');
});
