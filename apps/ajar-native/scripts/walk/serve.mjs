// The browser build of the app and the site's API on one address, so the browser needs no cross-site permission.
import { createServer, request as http } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon' };
export function serve(origin, work = '/tmp/ajar-app-walk') {
  const site = new URL(origin), port = Number(site.port) + 100, dist = join(work, 'dist');
  const srv = createServer((q, r) => {
    const p = q.url.split('?')[0];
    if (p.startsWith('/api/') || p.startsWith('/media/')) return q.pipe(http({ host: site.hostname, port: site.port, path: q.url, method: q.method, headers: { ...q.headers, host: site.host, origin } }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }).on('error', () => { r.writeHead(502); r.end(); }));
    const f = join(dist, p), file = extname(p) && existsSync(f) ? f : join(dist, 'index.html');
    r.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }); r.end(readFileSync(file));
  }).listen(port, '127.0.0.1');
  return { base: `http://127.0.0.1:${port}`, close: () => { srv.close(); srv.closeAllConnections(); } };
}
