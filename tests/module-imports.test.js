import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.resolve(__dirname, '..', 'public', 'src');

async function collectJsFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  return files;
}

const RELATIVE_IMPORT_RE = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;

test('alle relativen ES-Modul-Imports unter public/src verweisen auf existierende Dateien', async () => {
  const files = await collectJsFiles(srcDir);
  assert.ok(files.length > 0, 'Keine JS-Dateien unter public/src gefunden.');

  const missing = [];
  for (const file of files) {
    const content = await readFile(file, 'utf8');
    RELATIVE_IMPORT_RE.lastIndex = 0;
    let match;
    while ((match = RELATIVE_IMPORT_RE.exec(content)) !== null) {
      const specifier = match[1];
      const targetPath = path.resolve(path.dirname(file), specifier);
      try {
        await access(targetPath);
      } catch {
        missing.push(`${path.relative(srcDir, file)} -> ${specifier}`);
      }
    }
  }

  assert.deepEqual(missing, [], `Fehlende Modul-Ziele gefunden:\n${missing.join('\n')}`);
});

test('PointerController lässt sich ohne fehlende Bindungen importieren', async () => {
  const mod = await import('../public/src/input/pointer-controller.js');
  assert.equal(typeof mod.PointerController, 'function');
});
