import { lazy, type Route } from './routes-types';

// The account area draws through ViewScreen (src/server/mobile-views/account in the site). The one screen of its own is
// this phone's settings: alerts and Face ID unlock, which live on the device.
export const accountRoutes: Route[] = [
  ['/device', lazy(() => require('./screens/Settings').Settings), 'Settings on this device']
];
