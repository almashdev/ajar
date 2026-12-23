import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { ViewScreen } from '../ViewScreen';
import { accountRoutes } from '../routes-account';

// The member's portal: the account page, updates and this phone's settings.
const view = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(ViewScreen, { key: path, path }) });
const device = () => createElement(accountRoutes.find(([r]) => r === '/device')![1], { key: '/device', path: '/device' });
export const accountPortal: Portal[] = [{ id: 'account', label: 'My account', role: 'member', tabs: [view('rentals', 'My account', '/account'), view('updates', 'Updates', '/account/updates'), { id: 'settings', label: 'Settings', render: device }] }];
