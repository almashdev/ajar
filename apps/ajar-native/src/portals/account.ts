import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { accountRoutes } from '../routes-account';

// The member's portal: rentals, updates and settings.
const tab = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(accountRoutes.find(([r]) => r === path)![1], { key: path, path }) });
export const accountPortal: Portal[] = [{ id: 'account', label: 'My account', role: 'member', tabs: [tab('rentals', 'Rentals', '/account'), tab('updates', 'Updates', '/account/updates'), tab('settings', 'Settings', '/account/notifications')] }];
