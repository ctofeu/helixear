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

test('Rechtliches-Seiten und persönliche Angaben sind gegen Webcrawler-Indexierung geschützt', async () => {
  const robotsTxt = await readFile(path.join(publicDir, 'robots.txt'), 'utf8');
  assert.match(robotsTxt, /Disallow:\s*\/legal\//);
  assert.match(robotsTxt, /Disallow:\s*\/helixear\/legal\//);

  const expectedMeta = 'noindex, nofollow, noarchive, nosnippet, noimageindex';
  const legalFiles = await collectFiles(path.join(publicDir, 'legal'), ['.html']);
  assert.ok(legalFiles.length >= 2);

  for (const file of legalFiles) {
    const html = await readFile(file, 'utf8');
    assert.ok(
      html.includes(`<meta name="robots" content="${expectedMeta}" />`),
      `${path.basename(file)}: robots noindex-Meta fehlt`,
    );
    assert.ok(
      html.includes(`<meta name="googlebot" content="${expectedMeta}" />`),
      `${path.basename(file)}: googlebot noindex-Meta fehlt`,
    );
  }

  const impressumHtml = await readFile(path.join(publicDir, 'legal', 'impressum.html'), 'utf8');
  assert.ok((impressumHtml.match(/<section\s+data-nosnippet>/g) ?? []).length >= 3);

  const indexHtml = await readFile(path.join(publicDir, 'index.html'), 'utf8');
  assert.match(indexHtml, /href="\.\/legal\/datenschutz\.html"\s+rel="nofollow"/);
  assert.match(indexHtml, /href="\.\/legal\/impressum\.html"\s+rel="nofollow"/);

  // Keine echten/ungeplanten E-Mail-Adressen unter public/ (außer explizitem Platzhalter)
  const textFiles = await collectFiles(publicDir, ['.html', '.css', '.js', '.txt', '.svg']);
  const emailRe = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  const leaks = [];
  for (const file of textFiles) {
    const content = await readFile(file, 'utf8');
    const matches = content.match(emailRe) ?? [];
    for (const found of matches) {
      if (found.toLowerCase() !== 'kontakt@example.com') {
        leaks.push(`${path.relative(publicDir, file)}: ${found}`);
      }
    }
  }
  assert.deepEqual(leaks, [], `Ungeplante E-Mail-Adressen unter public/ gefunden:\n${leaks.join('\n')}`);
});
