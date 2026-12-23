import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { ViewScreen } from '../ViewScreen';

// The staff portal: the daily screens as tabs, every other page from the menu (the server shows each role its own).
const tab = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(ViewScreen, { key: path, path }) });
export const staffPortal: Portal[] = [{ id: 'staff', label: 'Staff', role: 'staff', tabs: [tab('today', 'Today', '/staff'), tab('requests', 'Requests', '/staff/requests'), tab('chat', 'Chat', '/staff/chat'), tab('alerts', 'Alerts', '/staff/alerts'), tab('menu', 'Menu', '/staff/menu')] }];
