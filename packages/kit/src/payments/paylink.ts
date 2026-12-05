// Tokenised links (a pay link, a sign link): 32 random bytes, URL-safe. The database keeps only the SHA-256, so a link
// is shown once (texted, emailed, or opened on the staff device) and cannot be read back from the database.
export function newLinkToken(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function linkTokenHash(token: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
/** A token as a link page accepts it: the URL-safe alphabet, 20 to 64 characters. Anything else is not looked up. */
export const isLinkToken = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{20,64}$/.test(t);
export const newPayToken = newLinkToken, payTokenHash = linkTokenHash, isPayToken = isLinkToken;
