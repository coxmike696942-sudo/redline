// A small static server for looking at public/ on this computer: node tools/serve.mjs [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };

export const serve = port => new Promise(ok => {
  const s = createServer(async (req, res) => {
    const path = decodeURIComponent(req.url.split('?')[0]);
    const file = join(root, path.endsWith('/') ? path + 'index.html' : extname(path) ? path : path + '.html');       // /signin is signin.html, as on Cloudflare
    try {
      if (!file.startsWith(root + sep)) throw 0;
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  s.listen(port, '127.0.0.1', () => ok(s));
});

if (process.argv[1] === fileURLToPath(import.meta.url)) { const s = await serve(+process.argv[2] || 5178); console.log('http://localhost:' + s.address().port); }
