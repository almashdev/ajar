// Pure route helpers (no React Native import, so they run under node --test).
/** "/rent?q=tent#x" to its path and query. */
export function split(to: string): { path: string; query: string } {
  const bare = to.split('#')[0]!;
  const i = bare.indexOf('?');
  return i < 0 ? { path: bare, query: '' } : { path: bare.slice(0, i), query: bare.slice(i + 1) };
}
/** Match "/listing/blue-tent" against "/listing/:slug" (the same rule as the server; a trailing * takes the rest). */
export function matches(route: string, path: string): boolean {
  const a = route.split('/').filter(Boolean), b = split(path).path.split('/').filter(Boolean);
  const star = a[a.length - 1] === '*';
  if (star ? b.length < a.length - 1 : a.length !== b.length) return false;
  return a.every((s, i) => s === '*' || s.startsWith(':') || s === b[i]);
}
/** The compare list after "?add=slug" or "?remove=slug": newest last, at most four. */
export function compareList(current: string[], query: string): string[] {
  const q = new URLSearchParams(query);
  const add = q.get('add'), remove = q.get('remove');
  const slug = /^[a-z0-9-]{1,120}$/;
  const kept = current.filter((s) => slug.test(s) && s !== remove && s !== add);
  return (add && slug.test(add) ? [...kept, add] : kept).slice(-4);
}
