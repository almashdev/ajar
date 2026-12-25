import { matches } from './path';
import { publicRoutes } from './routes-public';
import { accountRoutes } from './routes-account';
import { investorRoutes } from './routes-investor';
import { staffRoutes } from './routes-staff';
import { adminRoutes } from './routes-admin';
import type { Screen } from './routes-types';

const table = [...publicRoutes, ...accountRoutes, ...investorRoutes, ...staffRoutes, ...adminRoutes];
/** The screen of a path and its name in the bar, or null: the server's page, which brings its own name. */
export const screenFor = (path: string): [Screen, string] | null => { const r = table.find(([route]) => matches(route, path)); return r ? [r[1], r[2]] : null; };
