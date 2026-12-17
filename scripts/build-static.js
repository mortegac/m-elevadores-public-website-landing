'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'dist');
const LANDINGS = [
  'accesibilidad-residencial-elevadores',
  'instalacion-ascensores-montacargas',
  'mantencion-reparacion-ascensores',
];
const PUBLIC_DIRECTORIES = ['assets', ...LANDINGS];
const PUBLIC_EXTENSIONS = new Set([
  '.html', '.css', '.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif',
  '.svg', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.mp4', '.webm',
]);

async function collectFiles(directory) {
  const files = [];
  for (const entry of await fs.readdir(path.join(ROOT, directory), { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const relative = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`No se admiten enlaces simbólicos en los archivos públicos: ${relative}`);
    if (entry.isDirectory()) files.push(...await collectFiles(relative));
    else if (entry.isFile() && PUBLIC_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.push(relative);
  }
  return files;
}

async function build({ pages = false } = {}) {
  // Validate all inputs before replacing the previous output.
  const files = ['index.html', '404.html'];
  for (const directory of PUBLIC_DIRECTORIES) {
    const source = await fs.lstat(path.join(ROOT, directory));
    if (!source.isDirectory() || source.isSymbolicLink()) throw new Error(`Directorio público no válido: ${directory}`);
    files.push(...await collectFiles(directory));
  }
  const required = ['index.html', '404.html', path.join('assets', 'landing-system.css'), path.join('assets', 'clientes.css')];
  for (const landing of LANDINGS) required.push(path.join(landing, 'index.html'), path.join(landing, 'styles.css'));
  for (const relative of required) {
    const source = await fs.lstat(path.join(ROOT, relative));
    if (!source.isFile() || source.isSymbolicLink() || !files.includes(relative)) throw new Error(`Archivo público requerido no válido: ${relative}`);
  }

  // Delete only the fixed build directory inside this checkout, never a symlink.
  const resolvedOutput = path.resolve(OUTPUT);
  if (path.dirname(resolvedOutput) !== ROOT || path.basename(resolvedOutput) !== 'dist') throw new Error('Directorio de salida no permitido.');
  const previous = await fs.lstat(resolvedOutput).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (previous && (!previous.isDirectory() || previous.isSymbolicLink())) throw new Error('La salida dist debe ser un directorio normal.');
  await fs.rm(resolvedOutput, { recursive: true, force: true });
  await fs.mkdir(resolvedOutput, { recursive: true });
  for (const relative of files.sort()) {
    const target = path.join(resolvedOutput, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(path.join(ROOT, relative), target);
  }
  if (pages) {
    await fs.copyFile(path.join(ROOT, 'pages', 'worker.mjs'), path.join(OUTPUT, '_worker.js'));
    await fs.copyFile(path.join(ROOT, 'pages', '_routes.json'), path.join(OUTPUT, '_routes.json'));
  }
  console.log(`Build listo: ${files.length} archivos públicos en dist/.`);
}

if (require.main === module) {
  build({ pages: process.argv.includes('--pages') }).catch(error => {
    console.error(`No se pudo generar el sitio estático: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { build, LANDINGS };
