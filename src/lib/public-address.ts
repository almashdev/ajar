import { BlockList, isIP } from 'node:net';

// Which addresses on the internet the server may read for a member. Pure: unit tested in tests/unit/public-address.test.mjs.
const closed = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) closed.addSubnet(net, bits, 'ipv4');
const open6 = new BlockList(); open6.addSubnet('2000::', 3, 'ipv6');
// tunnels that carry an IPv4 address inside, and the documentation range
const closed6 = new BlockList(); for (const [net, bits] of [['2001::', 32], ['2002::', 16], ['2001:db8::', 32]] as const) closed6.addSubnet(net, bits, 'ipv6');
/** True for an IP address on the public internet. */
export function publicAddress(ip: string): boolean {
  const v = isIP(ip);
  return v === 4 ? !closed.check(ip, 'ipv4') : v === 6 ? open6.check(ip, 'ipv6') && !closed6.check(ip, 'ipv6') : false;
}
/** The address when it is https on its usual port with a real host name (no IP address, no sign-in inside), else null. */
export function publicUrl(address: string): URL | null {
  let u: URL; try { u = new URL(address); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/\.$/, '');
  if (h.startsWith('[') || isIP(h) || !h.includes('.') || /\.(local|internal|localhost|lan|home|corp|arpa)$/.test(h)) return null;
  return u;
}
