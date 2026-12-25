import test from 'node:test';
import assert from 'node:assert/strict';
import { SCALA_EXAMPLES, parseScalaKbm, parseScalaScl } from '../public/src/core/scala-parser.js';

const EPS = 1e-4;

test('parseScalaScl parst Verhältnisse, Cent-Werte, Kommentare und eingebaute Beispiele', () => {
  for (const [key, example] of Object.entries(SCALA_EXAMPLES)) {
    const div = parseScalaScl(example.scl, { fallbackName: example.name });
    assert.ok(div.id.startsWith('scl-'), `${key}: ungültige ID ${div.id}`);
    assert.equal(div.cents[0], 0);
    assert.ok(div.cents.length >= 5);
    assert.equal(div.cents.length, div.labels.length);
  }

  const pyth = parseScalaScl(SCALA_EXAMPLES['pythagorean-12'].scl);
  assert.equal(pyth.cents.length, 12);
  // Reine Quinte 3/2 = ~701.955¢
  assert.ok(Math.abs(pyth.cents[7] - 1200 * Math.log2(3 / 2)) < EPS);
  assert.equal(pyth.labels[7], '3/2');
});

test('parseScalaScl faltet Nicht-Oktav-Skalen (Bohlen-Pierce 3/1) in [0, 1200) und validiert Fehler', () => {
  const bpScl = [
    '! Bohlen-Pierce mini',
    'BP Tritave Test',
    '3',
    '5/3',
    '7/3',
    '3/1',
  ].join('\n');

  const div = parseScalaScl(bpScl);
  assert.equal(div.cents[0], 0);
  assert.ok(div.cents.every((c) => c >= 0 && c < 1200));
  assert.ok(Math.abs(div.periodCents - 1200 * Math.log2(3)) < EPS);

  assert.throws(() => parseScalaScl(''));
  assert.throws(() => parseScalaScl('Only one line'));
  assert.throws(() => parseScalaScl('Bad\n3\n100.0\n'));
  assert.throws(() => parseScalaScl('Bad\n1\nnot-a-pitch\n'));
});

test('parseScalaKbm liest Referenzton & Frequenz und leitet A4 korrekt ab', () => {
  const kbm432 = [
    '! 432 Hz mapping',
    '12',
    '0',
    '127',
    '60',
    '69',
    '432.0',
    '12',
    '0',
    '1',
    'x',
  ].join('\n');
  const parsed432 = parseScalaKbm(kbm432);
  assert.equal(parsed432.referenceNote, 69);
  assert.equal(parsed432.referenceHz, 432);
  assert.ok(Math.abs(parsed432.derivedA4Hz - 432) < EPS);
  assert.deepEqual(parsed432.mapping, [0, 1, null]);

  // C4 (MIDI 60) = 256 Hz (Verdi/scientific pitch) -> A4 = 256 * 2^(9/12)
  const kbmC256 = [
    '12',
    '0',
    '127',
    '60',
    '60',
    '256.0',
    '12',
  ].join('\n');
  const parsedC256 = parseScalaKbm(kbmC256);
  assert.ok(Math.abs(parsedC256.derivedA4Hz - 256 * Math.pow(2, 9 / 12)) < EPS);

  assert.throws(() => parseScalaKbm(''));
  assert.throws(() => parseScalaKbm('12\n0\n127'));
});
