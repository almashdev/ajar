import type { LiveData } from '@almash/kit/live-map';
import { roleOpens } from './menu.ts';

/** The map for one role: a pin links to its page only where that role opens the page. Marketing opens only some rentals (0289), so a rental is no link there. */
const shut = (role: string, href: string) => !roleOpens(role, href) || (role === 'marketing' && href.startsWith('/staff/requests/'));
export const forRole = (d: LiveData, role: string): LiveData => ({ ...d, pins: d.pins.map((p) => (p.href && shut(role, p.href) ? { ...p, href: null } : p)) });
