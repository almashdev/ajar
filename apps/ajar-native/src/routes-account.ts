import { createElement } from 'react';
import { lazy, type Route } from './routes-types';
import { split } from './path';
import { go } from './nav';
import { sessionChanged } from './changes';

export const accountRoutes: Route[] = [
  ['/account', lazy(() => function AccountHome() { return createElement(require('./screens/Rentals').Rentals, { openRequest: (id: string) => go(`/account/requests/${id}`) }); })],
  ['/account/requests/:id', lazy(() => function AccountRequest({ path }) { return createElement(require('./screens/Request').Request, { id: split(path).path.split('/')[3]! }); })],
  ['/account/updates', lazy(() => function AccountUpdates() { return createElement(require('./screens/Updates').Updates); })],
  ['/account/notifications', lazy(() => function AccountSettings() { return createElement(require('./screens/Settings').Settings, { signedOut: sessionChanged }); })]
];
