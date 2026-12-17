'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const slugs = [
  'accesibilidad-residencial-elevadores',
  'instalacion-ascensores-montacargas',
  'mantencion-reparacion-ascensores',
];

async function filesUnder(directory, prefix = '') {
  const files = [];
  for (const item of await fs.readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${item.name}` : item.name;
    if (item.isDirectory()) files.push(...await filesUnder(path.join(directory, item.name), relative));
    else files.push(relative);
  }
  return files.sort();
}

async function fixture() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'melevadores-static-build-'));
  await fs.mkdir(path.join(directory, 'scripts'));
  await fs.copyFile(path.join(root, 'scripts', 'build-static.js'), path.join(directory, 'scripts', 'build-static.js'));
  await fs.copyFile(path.join(root, 'index.html'), path.join(directory, 'index.html'));
  await fs.copyFile(path.join(root, '404.html'), path.join(directory, '404.html'));
  for (const folder of [...slugs, 'assets']) await fs.cp(path.join(root, folder), path.join(directory, folder), { recursive: true });
  return directory;
}

async function cleanup(directory) {
  assert.equal(path.dirname(directory), os.tmpdir());
  assert.ok(path.basename(directory).startsWith('melevadores-static-build-'));
  await fs.rm(directory, { recursive: true, force: true });
}

function build(directory) {
  const result = spawnSync(process.execPath, [path.join(directory, 'scripts', 'build-static.js')], {
    // The public output location must depend on the script, not the caller's cwd.
    cwd: os.tmpdir(),
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('el build publica únicamente los archivos públicos y conserva sus recursos', async () => {
  const directory = await fixture();
  try {
    await fs.writeFile(path.join(directory, 'server.js'), 'private server');
    await fs.mkdir(path.join(directory, 'test'));
    await fs.writeFile(path.join(directory, 'test', 'private.test.js'), 'private test');
    await fs.writeFile(path.join(directory, 'assets', '.secret.html'), 'private dotfile');
    await fs.writeFile(path.join(directory, 'assets', 'private.js'), 'private script');
    build(directory);

    const expected = ['index.html', '404.html'];
    for (const folder of [...slugs, 'assets']) {
      const files = await filesUnder(path.join(root, folder));
      expected.push(...files.map(file => `${folder}/${file}`));
    }
    const published = await filesUnder(path.join(directory, 'dist'));
    assert.deepEqual(published, expected.sort());
    for (const file of published) {
      assert.deepEqual(await fs.readFile(path.join(directory, 'dist', file)), await fs.readFile(path.join(root, file)), `${file}: el build debe conservar el recurso público`);
    }
  } finally { await cleanup(directory); }
});

test('reconstruir dist elimina restos sin alterar archivos fuera de la salida', async () => {
  const directory = await fixture();
  try {
    const outside = path.join(directory, 'important.txt');
    await fs.writeFile(outside, 'keep this file');
    build(directory);
    const first = await filesUnder(path.join(directory, 'dist'));
    await fs.writeFile(path.join(directory, 'dist', 'stale.html'), 'obsolete deployment artifact');
    build(directory);
    assert.deepEqual(await filesUnder(path.join(directory, 'dist')), first);
    assert.equal(await fs.readFile(outside, 'utf8'), 'keep this file');
    assert.equal(await fs.readFile(path.join(directory, 'index.html'), 'utf8'), await fs.readFile(path.join(root, 'index.html'), 'utf8'));
  } finally { await cleanup(directory); }
});

test('el build rechaza dist si es un enlace y conserva el directorio de destino', async context => {
  const directory = await fixture();
  try {
    const outside = path.join(directory, 'outside-dist');
    await fs.mkdir(outside);
    await fs.writeFile(path.join(outside, 'important.txt'), 'keep this file');
    try {
      await fs.symlink(outside, path.join(directory, 'dist'), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) {
        context.skip('El entorno no permite crear enlaces de directorio');
        return;
      }
      throw error;
    }
    const result = spawnSync(process.execPath, [path.join(directory, 'scripts', 'build-static.js')], { cwd: os.tmpdir(), encoding: 'utf8' });
    assert.notEqual(result.status, 0, 'El build debe rechazar un enlace como salida');
    assert.equal(await fs.readFile(path.join(outside, 'important.txt'), 'utf8'), 'keep this file');
    assert.ok((await fs.lstat(path.join(directory, 'dist'))).isSymbolicLink());
  } finally { await cleanup(directory); }
});

test('la configuración publica dist y resuelve las rutas de carpeta sin función Node', async () => {
  const configuration = JSON.parse(await fs.readFile(path.join(root, 'vercel.json'), 'utf8'));
  assert.equal(configuration.framework, null);
  assert.equal(configuration.outputDirectory, 'dist');
  assert.equal(configuration.trailingSlash, true);
  assert.ok(!configuration.functions, 'La entrega estática no debe requerir funciones');
  assert.ok(!configuration.rewrites, 'Los archivos públicos no deben enviarse a un servidor Node');

  for (const slug of slugs) {
    const html = await fs.readFile(path.join(root, slug, 'index.html'), 'utf8');
    const cssLinks = [...html.matchAll(/<link\b[^>]*href="([^"]+)"[^>]*>/gi)].map(match => match[1]).filter(href => href.includes('.css'));
    for (const href of cssLinks) {
      const destination = new URL(href.replaceAll('&amp;', '&'), `https://ventas.example.test/${slug}/`);
      if (destination.origin !== 'https://ventas.example.test') continue;
      assert.ok((await fs.stat(path.join(root, destination.pathname))).isFile(), `${slug}: recurso de ruta limpia ausente ${destination.pathname}`);
    }
  }
});
