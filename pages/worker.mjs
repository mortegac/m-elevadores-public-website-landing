const ROUTES = {
  'accesibilidad-residencial-elevadores': 'Accesibilidad',
  'instalacion-ascensores-montacargas': 'instalacion-ascensores-montacargas',
  // La API actual clasifica esta ruta como «Instalación»; se conserva el
  // contrato hasta confirmar cómo procesa el origen el servicio receptor.
  'mantencion-reparacion-ascensores': 'Instalación',
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function receiptPage(title, message, back, success) {
  const gtm = success ? `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-5TR6ZVP4');</script>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} | M-Elevadores</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Quicksand:wght@400;600;700&display=swap" rel="stylesheet">${gtm}<style>body{margin:0;font-family:Quicksand,sans-serif;color:#243c70;background:#f0f4ff}header{background:#243c70;padding:1.25rem 5%}header img{width:200px;max-width:80%;height:auto}main{max-width:38rem;margin:10vh auto;padding:2rem;background:white;border-radius:12px;box-shadow:0 3px 16px #243c7020}h1{color:#3962e9}a.button{display:inline-block;margin-top:1rem;padding:.8rem 1.2rem;background:#0070f3;color:white;border-radius:8px;text-decoration:none;font-weight:700}</style></head><body>${success ? '<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-5TR6ZVP4" height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>' : ''}<header><img src="https://images.prismic.io/m-elevadores/aCeGwCdWJ-7kSPL1_image.png?auto=format,compress" alt="M-Elevadores"></header><main><h1>${escapeHtml(title)}</h1><p${success ? ' class="success"' : ''}>${escapeHtml(message)}</p><a class="button" href="/${escapeHtml(back)}/">Volver a la página</a></main></body></html>`;
}

const MAX_BODY = 64 * 1024;
const RECEIPT_TTL = 600;
const COOKIE = 'm_elevadores_receipt';
const DEFAULT_UPSTREAM = 'https://www.melevadores.cl/api/cotizacion';
const encoder = new TextEncoder();

function reply(status, body, headers = {}) {
  return new Response(body, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  } });
}

async function readForm(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) return null;
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  if (request.body) {
    for await (const chunk of request.body) {
      size += chunk.byteLength;
      if (size > MAX_BODY) return null;
      text += decoder.decode(chunk, { stream: true });
    }
  }
  return new URLSearchParams(text + decoder.decode());
}

function sourceUrl(request, slug) {
  const url = new URL(request.url);
  const path = '/' + slug;
  try {
    const ref = new URL(request.headers.get('Referer'));
    if (ref.origin === url.origin && [path, path + '/', path + '/index.html'].includes(ref.pathname)) return ref.href;
  } catch { /* El navegador puede omitir el referente. */ }
  return url.origin + path;
}

function receiptCookie(request, value, ttl) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/gracias; Max-Age=${ttl}${secure}`;
}

async function receiptKey(secret) {
  if (!secret) throw new Error('Falta configurar FORM_CONFIRMATION_SECRET');
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function showReceipt(request, env) {
  const clear = { 'Set-Cookie': receiptCookie(request, '', 0) };
  const missing = () => reply(404, 'Esta confirmación no está disponible.', clear);
  const token = (request.headers.get('Cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  const match = token?.slice(COOKIE.length + 1).match(/^([a-z-]+)\.(\d{13})\.([a-f0-9]{64})$/);
  if (!match) return missing();
  const [, slug, stamp, mac] = match;
  const age = Date.now() - Number(stamp);
  if (!Object.hasOwn(ROUTES, slug) || age < 0 || age > RECEIPT_TTL * 1000) return missing();
  const signature = Uint8Array.from(mac.match(/../g), pair => parseInt(pair, 16));
  const key = await receiptKey(env.FORM_CONFIRMATION_SECRET);
  const ok = await crypto.subtle.verify('HMAC', key, signature, encoder.encode(slug + '.' + stamp));
  if (!ok) return missing();
  return reply(200, receiptPage('¡Gracias!', '¡Gracias! Te contactaremos pronto.', slug, true), clear);
}

async function submit(request, env) {
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/x-www-form-urlencoded') return reply(415, 'Formato no compatible.');
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply(403, 'Origen no permitido.');
  const form = await readForm(request);
  if (!form) return reply(413, 'El formulario es demasiado grande.');
  const slug = form.get('pagina');
  if (!Object.hasOwn(ROUTES, slug)) return reply(400, 'Página no válida.');
  const kind = form.get('formulario');
  const nombre = (form.get('nombre') || '').trim();
  const email = (form.get('email') || '').trim();
  const telefono = (form.get('telefono') || '').trim();
  const mensaje = (form.get('mensaje') || '').trim();
  if (!['hero', 'callback'].includes(kind) || nombre.length < 2 || nombre.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !/^\+\d{6,12}$/.test(telefono) || mensaje.length > 4000) {
    return reply(400, receiptPage('Revisa tus datos', 'Comprueba el nombre, correo y teléfono. El teléfono debe incluir el código de país, por ejemplo +56912345678.', slug, false));
  }
  const producto = sourceUrl(request, slug);
  const data = { nombre, email, telefono, producto, mensaje: kind === 'callback' ? `Solicitud de contacto desde: ${producto}` : mensaje, origen: ROUTES[slug] };
  const key = await receiptKey(env.FORM_CONFIRMATION_SECRET);
  try {
    const response = await fetch(env.COTIZACION_API_URL || DEFAULT_UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
      redirect: 'manual',
    });
    if (!response.ok || (await response.json())?.ok !== true) throw new Error('Receptor rechazó la cotización');
  } catch {
    console.error('Fallo del servicio de cotizaciones');
    return reply(502, receiptPage('No pudimos enviar tu solicitud', 'Inténtalo nuevamente o contáctanos directamente por teléfono o WhatsApp.', slug, false));
  }
  const value = slug + '.' + Date.now();
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value));
  const mac = Array.from(new Uint8Array(signature), byte => byte.toString(16).padStart(2, '0')).join('');
  return reply(303, null, { Location: '/gracias', 'Set-Cookie': receiptCookie(request, value + '.' + mac, RECEIPT_TTL) });
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/cotizacion') {
      if (request.method !== 'POST') return reply(405, 'Método no permitido.', { Allow: 'POST' });
      return submit(request, env);
    }
    if (path === '/gracias') {
      if (request.method !== 'GET') return reply(405, 'Método no permitido.', { Allow: 'GET' });
      return showReceipt(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};

