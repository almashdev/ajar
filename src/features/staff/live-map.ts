import type { LiveData } from '@almash/kit/live-map';
import { roleOpens } from './menu.ts';

/** The map for one role: a pin links to its page only where that role opens the page. */
export const forRole = (d: LiveData, role: string): LiveData => ({ ...d, pins: d.pins.map((p) => (p.href && !roleOpens(role, p.href) ? { ...p, href: null } : p)) });
