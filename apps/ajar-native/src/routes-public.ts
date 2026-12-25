import { lazy, type Route } from './routes-types';

const signIn = lazy(() => require('./screens/StaffSignIn').StaffSignIn);
export const publicRoutes: Route[] = [
  ['/compare', lazy(() => require('./screens/Compare').Compare)],
  ['/chat', lazy(() => require('./screens/Chat').Chat)],
  ['/staff-sign-in', signIn],
  ['/app/staff-callback', signIn]
];
