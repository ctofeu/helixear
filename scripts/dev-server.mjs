import http from 'node:http';
import { watch } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.resolve(__dirname, '..', 'public');
const host = '127.0.0.1';
const port = Number(process.env.PORT) || 4173;
const RELOAD_ENDPOINT = '/__dev_reload';
const RELOAD_SNIPPET = "<script>(()=>{const es=new EventSource('/__dev_reload');es.onmessage=(e)=>{if(e.data==='reload')location.reload();};})();</script>";

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const sseClients = new Set();
let reloadTimer = null;

function broadcastReload() {
  for (const res of sseClients) {
    res.write('data: reload\n\n');
  }
}

function scheduleReload() {
  if (reloadTimer !== null) {
    clearTimeout(reloadTimer);
  }
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    broadcastReload();
  }, 120);
}

let watcher = null;
try {
  watcher = watch(publicDir, { recursive: true }, () => {
    scheduleReload();
  });
} catch (err) {
  console.warn('Live-Reload-Watcher konnte nicht gestartet werden:', err.message);
}

const keepAliveInterval = setInterval(() => {
  for (const res of sseClients) {
    res.write(': ping\n\n');
  }
}, 20000);
if (typeof keepAliveInterval.unref === 'function') {
  keepAliveInterval.unref();
}

function resolvePublicPath(requestUrl) {
  const url = new URL(requestUrl ?? '/', `http://${host}:${port}`);
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }

  const relativePath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(publicDir, relativePath);
  const relativeToPublic = path.relative(publicDir, resolved);

  if (relativeToPublic.startsWith('..') || path.isAbsolute(relativeToPublic)) {
    return null;
  }

  return resolved;
}

function injectReloadSnippet(htmlBuffer) {
  const html = htmlBuffer.toString('utf8');
  if (html.includes('</body>')) {
    return Buffer.from(html.replace('</body>', `${RELOAD_SNIPPET}\n</body>`), 'utf8');
  }
  return Buffer.from(`${html}\n${RELOAD_SNIPPET}\n`, 'utf8');
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url ?? '/', `http://${host}:${port}`);

  if (reqUrl.pathname === RELOAD_ENDPOINT && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Method Not Allowed');
    return;
  }

  let filePath = resolvePublicPath(req.url);
  if (!filePath) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Bad Request');
    return;
  }

  try {
    const info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }

    let content = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

    if (ext === '.html' && req.method === 'GET') {
      content = injectReloadSnippet(content);
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    res.end(content);
  } catch (err) {
    const status = err && (err.code === 'ENOENT' || err.code === 'ENOTDIR') ? 404 : 500;
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(status === 404 ? 'Not Found' : 'Internal Server Error');
  }
});

server.listen(port, host, () => {
  console.log(`HelixEar Dev-Server (mit Live-Reload) läuft unter http://${host}:${port}/`);
});

function shutdown() {
  if (reloadTimer !== null) {
    clearTimeout(reloadTimer);
    reloadTimer = null;
  }
  clearInterval(keepAliveInterval);
  if (watcher) {
    watcher.close();
    watcher = null;
  }
  for (const res of sseClients) {
    res.end();
  }
  sseClients.clear();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
