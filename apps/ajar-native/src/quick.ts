import type { QuickAction } from '@almash/kit/native-app/glance';
// The app icon's long-press menu, for the first of the person's roles in this list (REQ-120). Every path is a page of the app
// (adapt.test.ts checks that).
const a = (id: string, title: string, symbol: string, path: string): QuickAction => ({ id, title, symbol, path });
export const QUICK: ReadonlyArray<readonly [string, readonly QuickAction[]]> = [
  ['admin', [a('today', 'Today', 'sun.max', '/staff'), a('requests', 'Rent requests', 'key', '/staff/requests'), a('chat', 'Chat', 'bubble.left.fill', '/staff/chat'), a('health', 'Site health', 'heart', '/admin/health')]],
  ['staff', [a('today', 'Today', 'sun.max', '/staff'), a('requests', 'Rent requests', 'key', '/staff/requests'), a('live', 'Pickups and returns', 'calendar', '/staff/live'), a('tasks', 'To dos', 'checklist', '/staff/tasks')]],
  ['investor', [a('dashboard', 'Dashboard', 'chart.bar', '/investor'), a('documents', 'Documents', 'doc.text', '/investor/documents')]],
  ['member', [a('search', 'Find something to rent', 'magnifyingglass', '/search'), a('rentals', 'My rentals', 'key', '/account'), a('list', 'List an item', 'plus.circle', '/account/listings/new'), a('updates', 'Updates', 'bell', '/account/updates')]],
  ['public', [a('search', 'Find something to rent', 'magnifyingglass', '/search'), a('earn', 'List your items', 'plus.circle', '/list-your-items'), a('sign-in', 'Sign in', 'person.fill', '/sign-in')]]
];
/** The acts that start, change or end a rental's pickup or return, so the card changes at once. */
export const changesGlance = (path: string): boolean => /^\/account\/requests\/[^/?]+/.test(path);
