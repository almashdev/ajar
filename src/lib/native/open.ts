// The app opens a page that must be done on the website (paying, payouts) in the phone's browser. Android hands every link to
// ajar.rent straight back to the app, so the app opens /api/app-links/open?to=<path>, which no app link covers, and this
// small page moves on to the real one inside the browser. Only a path on this site is accepted.
export function openPath(to: string | null): string | null {
  if (!to || to.length > 500 || !/^\/[A-Za-z0-9]/.test(to) || /[\\"'<>\s]/.test(to) || to.startsWith('/api/')) return null;
  return to;
}
export function openPage(path: string): string {
  const href = path.replace(/&/g, '&amp;');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${href}"><title>Ajar</title></head><body><p><a href="${href}">Continue on ajar.rent</a></p></body></html>`;
}
