import { lazy, type Route } from './routes-types';

// Screens of the staff area that the generic ViewScreen cannot draw.
export const staffRoutes: Route[] = [
  ['/staff/bug-reports/new', lazy(() => require('./screens/BugReport').BugReportScreen), 'Report a bug']
];
