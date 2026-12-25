import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import { buildShareUrl } from '../public/src/storage/share-codec.js';
import { encodeQrMatrix, gfMul, renderQrSvg, rsComputeEcc } from '../public/src/ui/qr-encoder.js';

function evalPoly(poly, x) {
  let y = 0;
  for (let i = 0; i < poly.length; i += 1) {
    y = gfMul(y, x) ^ poly[i];
  }
  return y;
}

test('rsComputeEcc liefert gültiges Reed-Solomon-Codeword mit Null-Syndromen', () => {
  const data = new Uint8Array([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11]);
  const eccLen = 7;
  const ecc = rsComputeEcc(data, eccLen);
  const full = new Uint8Array(data.length + ecc.length);
  full.set(data, 0);
  full.set(ecc, data.length);

  // Jedes Generator-Nullstellen-Element alpha^i muss Syndrom 0 ergeben
  let alpha = 1;
  for (let i = 0; i < eccLen; i += 1) {
    assert.equal(evalPoly(full, alpha), 0, `Syndrom für alpha^${i} war nicht 0`);
    alpha = gfMul(alpha, 2);
  }
});

test('encodeQrMatrix erzeugt für alle Versionen 1-20 korrekte Größen, Finder-, Timing- & Dark-Module', () => {
  const lengths = [10, 25, 45, 70, 95, 125, 145, 180, 220, 260, 310, 355, 410, 445, 505, 570, 630, 700, 775, 840];
  const seenVersions = new Set();

  for (const len of lengths) {
    const text = 'A'.repeat(len);
    const qr = encodeQrMatrix(text);
    seenVersions.add(qr.version);

    const expectedSize = 17 + 4 * qr.version;
    assert.equal(qr.size, expectedSize);
    assert.equal(qr.modules.length, expectedSize);

    // Finder-Pattern oben links: Rahmen schwarz, Innenkern 3x3 schwarz
    assert.equal(qr.modules[0][0], true);
    assert.equal(qr.modules[0][6], true);
    assert.equal(qr.modules[6][0], true);
    assert.equal(qr.modules[3][3], true);
    assert.equal(qr.modules[1][1], false);

    // Timing-Patterns
    for (let i = 8; i < qr.size - 8; i += 1) {
      assert.equal(qr.modules[6][i], i % 2 === 0);
      assert.equal(qr.modules[i][6], i % 2 === 0);
    }

    // Dark Module
    assert.equal(qr.modules[4 * qr.version + 9][8], true);
  }

  assert.equal(seenVersions.size, 20);
  assert.throws(() => encodeQrMatrix('X'.repeat(900)), RangeError);
});

test('renderQrSvg rendert gültiges SVG mit weißer Quiet-Zone für reale HelixEar-Share-URL', () => {
  const state = createDefaultState();
  state.tuning.a4Hz = 442;
  state.synth.answerProfile.waveform = 'sawtooth';
  const url = buildShareUrl(state, 'https://ctofeu.github.io/helixear/');
  const svg = renderQrSvg(url);

  assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(svg.includes('fill="#ffffff"'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith('</svg>'));
});
