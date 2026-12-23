// Sign-in and sign-out change who is signed in; the app frame listens and asks the server for the roles again.
const listeners = new Set<() => void>();
export function onSessionChange(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function sessionChanged(): void { for (const fn of [...listeners]) fn(); }
