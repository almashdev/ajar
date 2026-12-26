import { Share } from 'react-native';
import type { BarConfig, BarItem } from '@almash/kit/native-app/bar';
import { BAR, shareable } from './bar-map';
import { go, goHome, navRef, SITE } from './nav';
import { split } from './path';

/** What the buttons of the bar do for this person (kit native-app/bar): which screen has which is src/bar-map.ts. On a tab the
 *  tabs below already lead to the account and the updates, so only a person who is not signed in gets a button for it there. */
export function barFor({ roles, unread, phone }: { roles: string[]; unread: number; phone: string | null }): BarConfig {
  const member = roles.includes('member'), team = roles.includes('staff'), known = member || team || roles.includes('investor');
  return {
    map: BAR, phone, back: () => navRef.goBack(), canGoBack: () => navRef.isReady() && navRef.canGoBack(), home: goHome,
    buttons: (at) => {
      const tab = 'tab' in at, path = tab ? '/' : split(at.path).path;
      const to = (label: string, href: string, more: Partial<BarItem> = {}): BarItem => ({ label, onPress: () => go(href), ...more });
      return {
        alerts: member ? to('Updates', '/account/updates', { badge: unread }) : team ? to('Alerts', '/staff/alerts') : null,
        account: !known ? to('Sign in', '/sign-in') : member && !tab ? to('My Ajar', '/account') : null,
        search: to('Search rentals', '/search'),
        help: team ? to('Guide', '/staff/guide') : to('Chat with us', '/chat', { icon: 'chat', sf: 'message' }),
        bug: team ? to('Report a bug', `/staff/bug-reports/new?page=${encodeURIComponent(path)}`, { icon: 'news', sf: 'ladybug' }) : null,
        device: to('Settings on this device', '/device', { icon: 'settings', sf: 'gearshape' }),
        share: shareable(path) ? { label: 'Share', onPress: () => { void Share.share({ message: `${SITE}${path}`, url: `${SITE}${path}` }).catch(() => undefined); } } : null
      };
    }
  };
}
