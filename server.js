'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { LANDINGS } = require('./scripts/build-static');

const ROOT = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const forms = import('./pages/worker.mjs');
const confirmationSecret = process.env.FORM_CONFIRMATION_SECRET || crypto.randomBytes(32).toString('hex');

async function serveForm(req, res) {
  const { default: worker } = await forms;
  const origin = process.env.PUBLIC_BASE_URL || `http://${req.headers.host}`;
  const options = { method: req.method, headers: req.headers };
  if (req.method === 'POST') {
    options.body = Readable.toWeb(req);
    options.duplex = 'half';
  }
  const request = new Request(new URL(req.url, origin), options);
  const response = await worker.fetch(request, {
    FORM_CONFIRMATION_SECRET: confirmationSecret,
    COTIZACION_API_URL: process.env.COTIZACION_API_URL,
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}

async function handler(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'Solicitud no válida.'); }
  if (url.pathname === '/api/cotizacion' || url.pathname === '/gracias') return serveForm(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido.', { Allow: 'GET, HEAD' });
  if (url.pathname === '/' || url.pathname === '/index.html') {
    try {
      const data = await fs.readFile(path.join(ROOT, 'index.html'));
      return send(res, 200, req.method === 'HEAD' ? undefined : data, { 'Cache-Control': 'no-cache' });
    } catch { return send(res, 404, 'Página no encontrada.'); }
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return send(res, 400, 'Ruta no válida.'); }
  const segments = pathname.split('/').filter(Boolean);
  const isAsset = segments[0] === 'assets';
  if (!segments.length || (!isAsset && !LANDINGS.includes(segments[0])) || segments.some(s => s === '.' || s === '..' || s.startsWith('.') || s.includes('\\'))) return send(res, 404, 'Página no encontrada.');
  if (segments.length === 1 && !isAsset) {
    if (pathname === '/' + segments[0]) {
      res.writeHead(308, { Location: '/' + segments[0] + '/' + url.search, 'Cache-Control': 'no-cache' });
      return res.end();
    }
    segments.push('index.html');
  }
  const extension = path.extname(segments.at(-1)).toLowerCase();
  if (!Object.hasOwn(TYPES, extension)) return send(res, 404, 'Página no encontrada.');
  try {
    const data = await fs.readFile(path.join(ROOT, ...segments));
    res.writeHead(200, { 'Content-Type': TYPES[extension], 'X-Content-Type-Options': 'nosniff', 'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=3600' });
    return res.end(req.method === 'HEAD' ? undefined : data);
  } catch { return send(res, 404, 'Página no encontrada.'); }
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  http.createServer((req, res) => handler(req, res).catch(() => send(res, 500, 'Error interno.'))).listen(port, () => console.log(`M-Elevadores disponible en http://localhost:${port}`));
}

module.exports = { handler };
