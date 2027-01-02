// The app's portals and their tabs. Every tab is a page the server draws; the roles decide which portals show. Every other
// page opens from a tab: the member's from My Ajar, the team's from Menu, everything public from More.
export type Tab = { path: string; label: string; icon: string };
export type Portal = { id: string; label: string; role: 'public' | 'investor' | 'staff' | 'admin'; tabs: Tab[] };
const guest: Tab[] = [{ path: '/', label: 'Home', icon: 'home' }, { path: '/search', label: 'Search', icon: 'search' }, { path: '/list-your-items', label: 'Earn', icon: 'plus' }, { path: '/more', label: 'More', icon: 'menu' }];
const member: Tab[] = [{ path: '/', label: 'Home', icon: 'home' }, { path: '/search', label: 'Search', icon: 'search' }, { path: '/account', label: 'My Ajar', icon: 'bag' }, { path: '/account/updates', label: 'Updates', icon: 'bell' }, { path: '/more', label: 'More', icon: 'menu' }];
const rest: Portal[] = [
  { id: 'investor', label: 'Investor', role: 'investor', tabs: [{ path: '/investor', label: 'Dashboard', icon: 'home' }, { path: '/investor/documents', label: 'Documents', icon: 'doc' }, { path: '/investor/updates', label: 'Updates', icon: 'bell' }] },
  { id: 'staff', label: 'Team', role: 'staff', tabs: [{ path: '/staff', label: 'Today', icon: 'sun' }, { path: '/staff/requests', label: 'Requests', icon: 'bag' }, { path: '/staff/chat', label: 'Chat', icon: 'chat' }, { path: '/staff/alerts', label: 'Alerts', icon: 'bell' }, { path: '/staff/menu', label: 'Menu', icon: 'menu' }] },
  { id: 'admin', label: 'Admin', role: 'admin', tabs: [{ path: '/admin', label: 'Setup', icon: 'list' }, { path: '/admin/settings', label: 'Settings', icon: 'settings' }, { path: '/admin/health', label: 'Health', icon: 'health' }, { path: '/admin/audit', label: 'Audit', icon: 'shield' }] }
];
/** Is this page one of the person's tabs? A link to it switches to the tab and never opens a second copy over it. */
export const isTab = (path: string, roles: string[]): boolean => portalsFor(roles).some((p) => p.tabs.some((t) => t.path === path));
/** The portals of these roles, the person's own first: an investor or a team member opens on their work. */
export function portalsFor(roles: string[]): Portal[] {
  const site: Portal = { id: 'site', label: 'Ajar', role: 'public', tabs: roles.includes('member') ? member : guest };
  const own = rest.filter((p) => roles.includes(p.role));
  return roles.includes('member') ? [site, ...own] : [...own, site];
}
