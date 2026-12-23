import { matches } from './path';
import { publicRoutes } from './routes-public';
import { accountRoutes } from './routes-account';
import { investorRoutes } from './routes-investor';
import { staffRoutes } from './routes-staff';
import { adminRoutes } from './routes-admin';
import type { Screen } from './routes-types';

const table = [...publicRoutes, ...accountRoutes, ...investorRoutes, ...staffRoutes, ...adminRoutes];
export const screenFor = (path: string): Screen | null => table.find(([route]) => matches(route, path))?.[1] ?? null;
