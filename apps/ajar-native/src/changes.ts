// Sign-in and sign-out change who is signed in; the app frame listens and asks the server for the roles again.
const listeners = new Set<() => void>();
let changing = false;
export function onSessionChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function sessionChanged(): void { changing = true; for (const fn of [...listeners]) fn(); }
/** Between a sign-in or sign-out and the tabs of the new person. */
export const sessionChanging = () => changing;
export const sessionSettled = () => { changing = false; };
