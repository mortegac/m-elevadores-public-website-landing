'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');

const root = path.resolve(__dirname, '..');
const slugs = [
  'accesibilidad-residencial-elevadores',
  'instalacion-ascensores-montacargas',
  'mantencion-reparacion-ascensores',
];

function attributes(source) {
  return Object.fromEntries([...source.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)].map(match => [match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '']));
}

function elements(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))].map(match => attributes(match[1]));
}

async function assertLocalFile(reference, baseUrl, label) {
  const resolved = new URL(reference.replaceAll('&amp;', '&'), baseUrl);
  if (resolved.protocol !== 'file:') return null;
  assert.ok(!reference.startsWith('/'), `${label}: una ruta desde la raíz no es portable en file://`);
  const filename = fileURLToPath(resolved);
  const relative = path.relative(root, filename);
  assert.ok(relative && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative), `${label}: el recurso sale del proyecto`);
  const stat = await fs.stat(filename).catch(() => null);
  assert.ok(stat?.isFile(), `${label}: archivo local inexistente ${relative}`);
  return { url: resolved, filename };
}

test('el índice raíz permite abrir las tres landings sin servidor', async () => {
  const documentUrl = pathToFileURL(path.join(root, 'index.html'));
  const html = await fs.readFile(documentUrl, 'utf8');
  assert.equal(elements(html, 'meta').find(meta => meta.name === 'robots')?.content, 'noindex');
  for (const link of elements(html, 'link').filter(link => ['stylesheet', 'icon'].includes(link.rel))) await assertLocalFile(link.href, documentUrl, 'Índice raíz');
  const cards = [...html.matchAll(/<a\b[^>]*class="home-card"[^>]*>([\s\S]*?)<\/a>/gi)];
  assert.equal(cards.length, slugs.length, 'Cada servicio debe tener una tarjeta');
  for (const card of cards) {
    const images = elements(card[1], 'img');
    assert.equal(images.length, 1, 'Cada tarjeta debe tener una imagen');
    await assertLocalFile(images[0].src, documentUrl, 'Imagen de servicio');
  }
  const localLinks = [];
  for (const link of elements(html, 'a')) {
    const local = await assertLocalFile(link.href, documentUrl, 'Índice raíz');
    if (local) localLinks.push(local.filename);
  }
  for (const slug of slugs) assert.ok(localLinks.includes(path.join(root, slug, 'index.html')), `El índice raíz debe enlazar a ${slug}`);
});

for (const slug of slugs) {
  test(`${slug}: permanece disponible para campañas y excluida del índice de búsqueda`, async () => {
    const html = await fs.readFile(path.join(root, slug, 'index.html'), 'utf8');
    const url = new URL(`https://ventas.melevadores.cl/${slug}/`);
    const robots = elements(html, 'meta').find(meta => meta.name === 'robots');
    assert.equal(robots?.content, 'noindex');
    assert.equal(elements(html, 'link').find(link => link.rel === 'canonical')?.href, url.href);
    for (const link of elements(html, 'a').filter(link => link.href)) {
      const target = new URL(link.href, url);
      assert.ok(target.origin !== url.origin || !['/', '/index.html', '/index'].includes(target.pathname),
        `La landing enlaza a la portada: ${link.href}`);
    }
  });

  test(`${slug}: estilos e imágenes se resuelven al abrir index.html directamente`, async () => {
    const documentUrl = pathToFileURL(path.join(root, slug, 'index.html'));
    const html = await fs.readFile(documentUrl, 'utf8');
    const styles = elements(html, 'link').filter(link => (link.rel || '').split(/\s+/).includes('stylesheet'));
    const icons = elements(html, 'link').filter(link => (link.rel || '').split(/\s+/).includes('icon'));
    assert.ok(icons.length, 'La landing debe tener un ícono de pestaña');
    const resources = [...styles.map(link => link.href), ...icons.map(link => link.href), ...elements(html, 'img').map(image => image.src), ...elements(html, 'video').map(video => video.src)].filter(Boolean);
    const localStyles = [];
    for (const reference of resources) {
      const local = await assertLocalFile(reference, documentUrl, slug);
      if (local && styles.some(link => link.href === reference)) localStyles.push(local);
    }
    assert.ok(localStyles.some(style => path.basename(style.filename) === 'landing-system.css'), 'El sistema visual debe estar disponible como archivo local');
    assert.ok(localStyles.some(style => path.basename(style.filename) === 'styles.css'), 'Los estilos específicos deben estar disponibles como archivo local');
    for (const style of localStyles) {
      const css = await fs.readFile(style.filename, 'utf8');
      const urls = [...css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].map(match => match[2]);
      for (const reference of urls.filter(ref => ref && !ref.startsWith('#'))) await assertLocalFile(reference, style.url, `${slug}: ${path.basename(style.filename)}`);
    }
  });

  test(`${slug}: las otras landings se abren como archivos y bajo un subdirectorio estático`, async () => {
    const documentUrl = pathToFileURL(path.join(root, slug, 'index.html'));
    const html = await fs.readFile(documentUrl, 'utf8');
    const links = elements(html, 'a').filter(link => link.href);
    const resolved = [];
    for (const link of links) {
      const local = await assertLocalFile(link.href, documentUrl, `${slug}: enlace`);
      if (local) resolved.push(local);
    }
    for (const other of slugs.filter(value => value !== slug)) {
      const expected = path.join(root, other, 'index.html');
      const local = resolved.find(item => item.filename === expected);
      assert.ok(local, `${slug}: debe enlazar directamente al index.html de ${other}`);
      const source = links.find(link => new URL(link.href, documentUrl).href === local.url.href).href;
      const hosted = new URL(source, `https://example.test/campanas/${slug}/index.html`);
      assert.equal(hosted.pathname, `/campanas/${other}/index.html`, 'La navegación debe conservar el subdirectorio de publicación');
    }
  });
}
