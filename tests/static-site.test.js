import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');

async function collectFiles(dir, extensions) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(fullPath, extensions));
    } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      files.push(fullPath);
    }
  }
  return files;
}

test('benötigte GitHub-Pages- und Rechtliches-Dateien existieren unter public/', async () => {
  for (const rel of ['index.html', 'favicon.svg', 'legal/datenschutz.html', 'legal/impressum.html']) {
    await access(path.join(publicDir, rel));
  }
});

test('alle HTML-Referenzen unter public/ sind relativ, existieren und laden keine Drittanbieter-Ressourcen', async () => {
  const htmlFiles = await collectFiles(publicDir, ['.html']);
  assert.ok(htmlFiles.length >= 3);

  const attrRe = /\b(?:href|src)=["']([^"']+)["']/gi;
  const issues = [];

  for (const file of htmlFiles) {
    const html = await readFile(file, 'utf8');
    const relFile = path.relative(publicDir, file);
    attrRe.lastIndex = 0;
    let match;

    while ((match = attrRe.exec(html)) !== null) {
      const target = match[1].trim();
      if (target.startsWith('#') || target.startsWith('data:') || target.startsWith('mailto:')) {
        continue;
      }
      if (/^https?:\/\//i.test(target) || target.startsWith('//')) {
        issues.push(`${relFile}: externe Referenz nicht erlaubt (${target})`);
        continue;
      }
      if (target.startsWith('/')) {
        issues.push(`${relFile}: absoluter Root-Pfad bricht auf GitHub Pages (${target})`);
        continue;
      }
      const cleanTarget = target.split('#')[0].split('?')[0];
      const resolved = path.resolve(path.dirname(file), cleanTarget);
      try {
        await access(resolved);
      } catch {
        issues.push(`${relFile}: fehlendes Ziel (${target})`);
      }
    }
  }

  assert.deepEqual(issues, [], issues.join('\n'));
});

test('CSS unter public/ lädt keine externen Fonts oder Ressourcen', async () => {
  const cssFiles = await collectFiles(publicDir, ['.css']);
  assert.ok(cssFiles.length >= 1);

  for (const file of cssFiles) {
    const css = await readFile(file, 'utf8');
    assert.doesNotMatch(css, /@import\s+url\s*\(\s*['"]?https?:/i);
    assert.doesNotMatch(css, /fonts\.googleapis\.com/i);
    assert.doesNotMatch(css, /url\s*\(\s*['"]?https?:/i);
  }
});

test('package.json enthält bewusst kein build-Skript (direkter public/-Deploy auf GitHub Pages)', async () => {
  const pkgRaw = await readFile(path.join(rootDir, 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);
  assert.equal(pkg.scripts?.build, undefined);
});
