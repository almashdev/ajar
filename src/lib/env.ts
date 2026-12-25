// Server environment, read at call time (never at import, so a build without secrets works).
export const env = (k: string): string | undefined => { const v = process.env[k]; return v && v.trim() ? v.trim() : undefined; };
export function required(k: string): string { const v = env(k); if (!v) throw new Error(`Missing environment value ${k}`); return v; }
/** The live site. Only an environment that says it is something else (test, development, staging, local) is not live: a
 *  server where APP_ENV was forgotten or misspelled counts as live, so no pretend card, rate or phone alert can run there. */
export const isProd = () => { const a = env('APP_ENV')?.toLowerCase(); return a ? !['test', 'development', 'staging', 'local'].includes(a) : process.env.NODE_ENV === 'production'; };
export const appUrl = () => (env('APP_URL') ?? 'https://ajar.rent').replace(/\/$/, '');
export const SLUG = 'ajar';
