import type { SignWords } from '@almash/kit/sign-docs';

/** The words of Ajar for the kit's documents to sign. */
export const SIGN_WORDS: SignWords = { brand: 'Ajar', find: 'a member or a rental business', party: { account: 'Member', business: 'Rental business' }, timeZone: 'America/Toronto', base: '/staff/documents', api: '/api/staff/sign-doc' };
