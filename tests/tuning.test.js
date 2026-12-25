import test from 'node:test';
import assert from 'node:assert/strict';
import {
  A4_ABS_CENTS,
  CENTS_PER_OCTAVE,
  PRESET_DIVISIONS,
  applyOvertoneSnap,
  applySnap,
  buildOvertoneNodes,
  centsToFrequency,
  centsToSpiralAngle,
  createCustomDivision,
  createEdoDivision,
  findNearestNode,
  formatCentsAsNote,
  frequencyToCents,
  spiralAngleToCents,
} from '../public/src/core/tuning.js';

const EPS = 1e-6;

test('centsToFrequency und frequencyToCents sind konsistente Umkehrfunktionen', () => {
  assert.ok(Math.abs(centsToFrequency(A4_ABS_CENTS) - 440) < EPS);
  assert.ok(Math.abs(centsToFrequency(A4_ABS_CENTS + CENTS_PER_OCTAVE) - 880) < EPS);
  assert.ok(Math.abs(centsToFrequency(A4_ABS_CENTS - CENTS_PER_OCTAVE) - 220) < EPS);

  const microHz = centsToFrequency(A4_ABS_CENTS, { a4Hz: 442, microOffsetCents: 10 });
  assert.ok(Math.abs(frequencyToCents(microHz, { a4Hz: 442, microOffsetCents: 10 }) - A4_ABS_CENTS) < EPS);

  assert.ok(Number.isNaN(frequencyToCents(0)));
  assert.ok(Number.isNaN(frequencyToCents(-110)));
});

test('createEdoDivision und createCustomDivision validieren Eingaben', () => {
  const div17 = PRESET_DIVISIONS['17-tet'];
  assert.equal(div17.stepsPerOctave, 17);
  assert.equal(div17.cents.length, 17);
  assert.equal(div17.cents[0], 0);
  assert.ok(Math.abs(div17.cents[1] - 1200 / 17) < EPS);

  assert.throws(() => createEdoDivision(0), RangeError);
  assert.throws(() => createEdoDivision(73), RangeError);
  assert.throws(() => createEdoDivision(12.5), RangeError);

  const custom = createCustomDivision({
    id: 'my-scale',
    name: 'Test',
    cents: [700, 0, 400],
    labels: ['Quinte', 'Grundton', 'Terz'],
  });
  assert.deepEqual(custom.cents, [0, 400, 700]);
  assert.deepEqual(custom.labels, ['Grundton', 'Terz', 'Quinte']);

  assert.throws(() => createCustomDivision({ cents: [] }), TypeError);
  assert.throws(() => createCustomDivision({ cents: [0, 1200] }), RangeError);
  assert.throws(() => createCustomDivision({ cents: [100, 100] }), RangeError);
});

test('findNearestNode behandelt Oktavgrenzen korrekt', () => {
  const div12 = PRESET_DIVISIONS['12-tet'];
  const nearNextOctave = findNearestNode(1190, div12);
  assert.equal(nearNextOctave.nodeCents, 1200);
  assert.equal(nearNextOctave.octave, 1);
  assert.equal(nearNextOctave.stepIndex, 0);
  assert.equal(nearNextOctave.label, 'C');
  assert.ok(Math.abs(nearNextOctave.deltaCents - -10) < EPS);

  const nearPrevOctave = findNearestNode(-15, div12);
  assert.equal(nearPrevOctave.nodeCents, 0);
  assert.equal(nearPrevOctave.octave, 0);
  assert.ok(Math.abs(nearPrevOctave.deltaCents - -15) < EPS);
});

test('applySnap rastet nur innerhalb des Radius und wenn aktiviert', () => {
  const div12 = PRESET_DIVISIONS['12-tet'];

  const snapped = applySnap(4820, div12, { enabled: true, radiusCents: 35 });
  assert.equal(snapped.snapped, true);
  assert.equal(snapped.outputCents, 4800);

  const outside = applySnap(4845, div12, { enabled: true, radiusCents: 35 });
  assert.equal(outside.snapped, false);
  assert.equal(outside.outputCents, 4845);

  const disabled = applySnap(4810, div12, { enabled: false, radiusCents: 50 });
  assert.equal(disabled.snapped, false);
  assert.equal(disabled.outputCents, 4810);
});

test('Spiralwinkel-Konvertierung dreht im Uhrzeigersinn und ist umkehrbar', () => {
  const start = centsToSpiralAngle(0);
  assert.ok(Math.abs(start - -Math.PI / 2) < EPS);

  const quarter = centsToSpiralAngle(300);
  assert.ok(quarter > start);
  assert.ok(Math.abs(quarter - 0) < EPS);

  for (const cents of [-1200, 0, 350, 4800, 5700, 6234]) {
    const angle = centsToSpiralAngle(cents, { turnsPerOctave: 1.5 });
    const roundTrip = spiralAngleToCents(angle, { turnsPerOctave: 1.5 });
    assert.ok(Math.abs(roundTrip - cents) < EPS);
  }
});

test('buildOvertoneNodes, applyOvertoneSnap und formatCentsAsNote berechnen Naturtöne exakt', () => {
  assert.equal(formatCentsAsNote(2400), 'C2');
  assert.equal(formatCentsAsNote(5700), 'A4');
  assert.equal(formatCentsAsNote(5712), 'A4+12¢');

  const partials = buildOvertoneNodes({ rootCents: 2400, count: 8, minCents: 2400, maxCents: 6000 });
  assert.equal(partials.length, 8);
  assert.equal(partials[0].partial, 1);
  assert.ok(Math.abs(partials[1].absCents - 3600) < EPS); // 2. Naturton: Oktave
  assert.ok(Math.abs(partials[2].absCents - (2400 + 1200 * Math.log2(3))) < EPS); // 3. Naturton: Duodezime
  assert.ok(partials[0].intensity > partials[3].intensity && partials[3].intensity > partials[7].intensity);

  const snapped = applyOvertoneSnap(3618, partials, { enabled: true, radiusCents: 35 });
  assert.equal(snapped.snapped, true);
  assert.equal(snapped.nearest.partial, 2);
  assert.ok(Math.abs(snapped.outputCents - 3600) < EPS);
});
