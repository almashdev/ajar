import { lazy, type Route } from './routes-types';

const signIn = lazy(() => require('./screens/StaffSignIn').StaffSignIn);
export const publicRoutes: Route[] = [
  ['/compare', lazy(() => require('./screens/Compare').Compare), 'Compare'],
  ['/chat', lazy(() => require('./screens/Chat').Chat), 'Chat with us'],
  ['/staff-sign-in', signIn, 'Team sign-in'],
  ['/app/staff-callback', signIn, 'Team sign-in']
];
