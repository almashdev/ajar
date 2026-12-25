// What the Reviews page shows, on the website and in the app.
export interface Review { id: string; rating: number; body: string; reply: string | null; status: string; at: string; title: string; slug: string | null; renter: string; lister: string }
export interface Question { id: string; body: string; answer: string | null; status: string; staff_hidden: boolean; at: string; title: string; slug: string | null; asker: string; lister: string }
export const questionState = (q: Question): string | null => (q.staff_hidden ? 'Hidden by our team' : q.status === 'hidden' ? 'Taken away by the lister' : q.status === 'open' ? 'Not answered yet, not public' : null);
