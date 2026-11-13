// Server environment, read at call time (never at import, so a build without secrets works).
export const env = (k: string): string | undefined => { const v = process.env[k]; return v && v.trim() ? v.trim() : undefined; };
export function required(k: string): string { const v = env(k); if (!v) throw new Error(`Missing environment value ${k}`); return v; }
export const isProd = () => env('APP_ENV') === 'production';
export const appUrl = () => (env('NEXT_PUBLIC_APP_URL') ?? 'https://ajar.rent').replace(/\/$/, '');
export const SLUG = 'ajar';
