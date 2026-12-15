/**
 * Serves the static export (`out/`) the way a static host does: files as they are, folders by
 * their index.html, unknown paths by 404.html. For the e2e run and `pnpm start`; no dependency.
 *
 *   node scripts/serve-static.mjs <dir> <port>
 */
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

const [dir = 'out', port = '3703'] = process.argv.slice(2);
const root = path.resolve(dir);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function file(p) {
  try {
    const s = statSync(p);
    if (s.isFile()) return p;
    if (s.isDirectory()) return file(path.join(p, 'index.html'));
  } catch {
    return null;
  }
  return null;
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const target = path.join(root, decodeURIComponent(url.pathname));
  if (!target.startsWith(root)) {
    res.writeHead(400).end();
    return;
  }
  const found = file(target) ?? file(`${target}.html`);
  const served = found ?? path.join(root, '404.html');
  res.writeHead(found ? 200 : 404, {
    'content-type': TYPES[path.extname(served)] ?? 'application/octet-stream',
  });
  createReadStream(served).pipe(res);
}).listen(Number(port), '127.0.0.1', () =>
  console.log(`serving ${root} on http://127.0.0.1:${port}`),
);
