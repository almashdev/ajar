// Import from the module paths (@almash/kit/sso, /internal, /security ...): several modules are server only and some touch
// the browser, so a root barrel would drag both into every bundle. This file lists the modules and their weight.
export const MODULES = ['sso', 'internal', 'security', 'auth', 'db', 'email', 'comms', 'payments', 'storage', 'track', 'live', 'alerts', 'sort', 'seo', 'guides', 'learn', 'forms', 'time', 'places', 'platform', 'lint', 'ui'] as const;
export type KitModule = (typeof MODULES)[number];
export const KIT_CONTRACT = 'v1' as const;
