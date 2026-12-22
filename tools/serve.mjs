// A plain static server for development and tests.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
export function serve(dir, { port = 0, before = null } = {}) {
  let chain = Promise.resolve();
  const s = createServer(async (q, r) => {
    let p = normalize(decodeURIComponent(q.url.split('?')[0]));
    if (p.endsWith('/')) p += 'index.html';
    if (before && p === '/index.html') { chain = chain.then(before).catch(e => console.error(e.message)); await chain; }
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    r.end(readFileSync(f));
  });
  return new Promise(res => s.listen(port, () => res({ port: s.address().port, close: () => s.close() })));
}
