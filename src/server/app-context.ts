// The store app's request (REQ-094). The mobile API runs the website's own server functions and actions, so the app gets
// the same rules, limits and emails. Inside inApp() the session comes from the bearer token, never a cookie:
// currentAccount, currentStaff and currentInvestor read it here, and startSession hands the new token back to the app.
import { AsyncLocalStorage } from 'node:async_hooks';

export interface AppCall {
  /** the member session token, the sealed staff session and the investor session token the request carried */
  member: string | null; staff: string | null; investor: string | null;
  /** set when this request signed a member in (the app stores it) or out */
  issued: string | null; ended: boolean;
}
const store = new AsyncLocalStorage<AppCall>();
export const appCall = (): AppCall | null => store.getStore() ?? null;
export const inApp = <T>(c: AppCall, f: () => Promise<T>): Promise<T> => store.run(c, f);
