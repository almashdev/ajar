/** Wanted requests near a lister, for the web page and the app screen. */
export interface WantedNear { place: string | null; km: number; rows: Array<{ id: string; title: string; details: string; quantity: number; start_date: string; end_date: string; budget_cents: number | null; category_id: string | null; category: string | null; place: string | null; km: number | null; invited: boolean }> }
/** The listing form with the name and category of a request filled in. */
export const listYours = (q: { title: string; category_id: string | null }): string => `/account/listings/new?${new URLSearchParams({ title: q.title, ...(q.category_id ? { category: q.category_id } : {}) }).toString()}`;
