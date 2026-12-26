// Lens (REQ-112): Ajar's private pages on top of the kit's list (kit lens/model.ts lensSkip). The recorder and /api/lens both use it.
export const LENS_SKIP = /^\/(account|answer|ask|claim|link-expired|unsubscribe|verify-email|reset-password|update-password|create-account|become-a-lister|list-your-items|review|pay|sign|sp|st|u|cal|investor)(\/|$)/i;
