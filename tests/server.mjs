// Small local web server that behaves like GitHub Pages. Start it with: npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const port = Number(process.env.PORT || 4173);
// For example /anasweh-family-tree, to try the site inside a folder as on github.io.
const folder = process.env.SITE_FOLDER || '';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};
// Only the website itself is served, never other files in the folder.
const allowed = /^(index\.html|404\.html|(admin|css|js|img|fonts|data|photos)[\\/].+)$/;

createServer(async (request, response) => {
  let path = '';
  try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); } catch { /* answered with 404 */ }
  if (!path.startsWith(`${folder}/`)) path = '/outside';
  else path = path.slice(folder.length);
  if (path === '/admin') {
    response.writeHead(301, { location: `${folder}/admin/` }).end();
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(path).split(sep).filter(Boolean).join(sep);
  try {
    if (!allowed.test(file) || file.includes('..')) throw new Error('not served');
    const body = await readFile(join(root, file));
    response.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  } catch {
    response.writeHead(404, { 'content-type': types['.html'] }).end(await readFile(join(root, '404.html')));
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}${folder}/`));
