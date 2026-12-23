import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { ViewScreen } from '../ViewScreen';

// What everyone sees, before and without signing in: the home page, browse, search and More (menu, footer, sign-in).
const tab = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(ViewScreen, { key: path, path }) });
export const publicPortal: Portal[] = [{ id: 'site', label: 'Ajar', role: 'public', tabs: [tab('home', 'Home', '/'), tab('rent', 'Rent', '/rent'), tab('search', 'Search', '/search'), tab('more', 'More', '/more')] }];
