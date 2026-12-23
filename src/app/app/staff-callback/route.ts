// Where the store app's staff sign-in comes back. On most phones this link opens the app by itself. When the browser
// stays here instead, the button opens the app: the code is useless without the verifier only that app holds.
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const keep = new URLSearchParams();
  for (const k of ['code', 'state', 'problem']) { const v = q.get(k); if (v && /^[A-Za-z0-9_.-]{1,3000}$/.test(v)) keep.set(k, v); }
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Back to the Ajar app</title></head><body style="font-family:system-ui;padding:24px"><h1 style="font-size:22px">Back to the Ajar app</h1><p><a href="ajar://app/staff-callback?${keep.toString().replace(/&/g, '&amp;')}">Open the app to finish signing in</a></p></body></html>`;
  return new Response(html, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
