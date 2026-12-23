import { createElement } from 'react';
import type { Portal } from '@almash/kit/native-app/PortalShell';
import { ViewScreen } from '../ViewScreen';

// The investor portal: the same three pages as the website.
const view = (id: string, label: string, path: string) => ({ id, label, render: () => createElement(ViewScreen, { key: path, path }) });
export const investorPortal: Portal[] = [{ id: 'investor', label: 'Investor', role: 'investor', tabs: [view('home', 'Dashboard', '/investor'), view('documents', 'Documents', '/investor/documents'), view('updates', 'Updates', '/investor/updates')] }];
