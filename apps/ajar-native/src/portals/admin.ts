import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { ViewScreen } from '../ViewScreen';

// The Admin portal: Setup, settings, health and the audit log as tabs; the rest is in the staff menu, under Admin.
const tab = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(ViewScreen, { key: path, path }) });
export const adminPortal: Portal[] = [{ id: 'admin', label: 'Admin', role: 'admin', tabs: [tab('setup', 'Setup', '/admin'), tab('settings', 'Settings', '/admin/settings'), tab('health', 'Health', '/admin/health'), tab('audit', 'Audit', '/admin/audit'), tab('menu', 'Menu', '/staff/menu')] }];
