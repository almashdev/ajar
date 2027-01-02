import type { QuoteBoard, QuoteStart, QuoteWords } from '@almash/kit/supplier-quotes';

export const QUOTE_WORDS: QuoteWords = { api: '/api/staff/supplier-quotes', kinds: [['shop', 'Rental shop'], ['other', 'Another supplier']], buys: 'both' };
/** What to do next with a supplier, most urgent first: a step somebody wrote down, or an answer that is late. */
export interface DueStep { what: string; /** the supplier */ id: string; supplier: string; words: string; due: string }
export type Board = QuoteBoard & { due: DueStep[] };
/** The form opens for a lead when a page leads here from one. */
export const startFor = (lead: string | undefined, name: string | null | undefined): QuoteStart | undefined => (lead && /^[0-9a-f-]{36}$/.test(lead) ? { title: name ? `For ${name}` : 'For a lead', about_kind: 'lead', about_ref: lead } : undefined);
