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
  computeOvertoneBendBounds,
  createCustomDivision,
  createEdoDivision,
  findNearestNode,
  formatCentsAsNote,
  frequencyToCents,
  resolveLooseSnap,
  resolveOvertoneBend,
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

  // Unbeschränkte Von–Bis-Auswahl (z. B. 4..64)
  const slice = buildOvertoneNodes({ rootCents: 2400, minPartial: 4, maxPartial: 64 });
  assert.equal(slice.length, 61);
  assert.equal(slice[0].partial, 4);
  assert.equal(slice[60].partial, 64);
  assert.ok(slice[0].intensity > slice[60].intensity);
});

test('resolveOvertoneBend erzwingt klaren Erst-Snap, asymmetrische Bend-Ratio & relativen Spielraum', () => {
  const nodes = buildOvertoneNodes({ rootCents: 2400, minPartial: 1, maxPartial: 16 });
  // Erst-Snap auch weit zwischen 1. und 2. Oberton (Abstand 1200¢ -> 2400..3600)
  const initial = resolveOvertoneBend({
    rawCents: 2800,
    anchorIndex: null,
    overtoneNodes: nodes,
    bendRatioUp: 0.5,
    bendRatioDown: 0.25,
    snapEnabled: true,
  });
  assert.equal(initial.snapped, true);
  assert.equal(initial.anchorIndex, 0);
  assert.equal(initial.outputCents, 2400);

  // Bend nach oben innerhalb 50 % von 1200¢ (600¢)
  const bentUp = resolveOvertoneBend({
    rawCents: 2950,
    anchorIndex: 0,
    overtoneNodes: nodes,
    bendRatioUp: 0.5,
    bendRatioDown: 0.25,
    snapEnabled: true,
  });
  assert.equal(bentUp.snapped, false);
  assert.equal(bentUp.outputCents, 2950);
  assert.equal(bentUp.anchorIndex, 0);

  // Überschreiten nach oben -> zweiter Snap auf 2. Oberton (3600¢)
  const snappedNext = resolveOvertoneBend({
    rawCents: 3050,
    anchorIndex: 0,
    overtoneNodes: nodes,
    bendRatioUp: 0.5,
    bendRatioDown: 0.25,
    snapEnabled: true,
  });
  assert.equal(snappedNext.snapped, true);
  assert.equal(snappedNext.anchorIndex, 1);
  assert.equal(snappedNext.outputCents, 3600);

  // Asymmetrie nach unten bei Oberton 2 (gapDown = 1200¢ -> maxBendDown = 300¢)
  const bentDownOk = resolveOvertoneBend({
    rawCents: 3320,
    anchorIndex: 1,
    overtoneNodes: nodes,
    bendRatioUp: 0.5,
    bendRatioDown: 0.25,
    snapEnabled: true,
  });
  assert.equal(bentDownOk.snapped, false);

  const snappedDown = resolveOvertoneBend({
    rawCents: 3250,
    anchorIndex: 1,
    overtoneNodes: nodes,
    bendRatioUp: 0.5,
    bendRatioDown: 0.25,
    snapEnabled: true,
  });
  assert.equal(snappedDown.snapped, true);
  assert.equal(snappedDown.anchorIndex, 0);

  // Engere obere Obertöne haben automatisch kleineren absoluten Bend-Bereich
  const lowBounds = computeOvertoneBendBounds(0, nodes, { bendRatioUp: 0.45, bendRatioDown: 0.35 });
  const highBounds = computeOvertoneBendBounds(14, nodes, { bendRatioUp: 0.45, bendRatioDown: 0.35 });
  assert.ok(highBounds.maxBendUp < lowBounds.maxBendUp * 0.15);
});

test('resolveLooseSnap schnappt am Nachbar-Radius ein und meldet dualCents bei Überlappung', () => {
  const div12 = PRESET_DIVISIONS['12-tet'];

  // Ohne Überlappung (r = 35¢ < 50¢ in 12-TET): bis 4864 solo benden, ab 4865 auf 4900 einschnappen
  const bendBefore = resolveLooseSnap({
    bentCents: 4864,
    anchorCents: 4800,
    division: div12,
    snapRadiusCents: 35,
  });
  assert.equal(bendBefore.snapped, false);
  assert.equal(bendBefore.snappedToNewAnchor, false);
  assert.equal(bendBefore.outputCents, 4864);
  assert.equal(bendBefore.dualCents, null);

  const snapAtNeighbor = resolveLooseSnap({
    bentCents: 4865,
    anchorCents: 4800,
    division: div12,
    snapRadiusCents: 35,
  });
  assert.equal(snapAtNeighbor.snapped, true);
  assert.equal(snapAtNeighbor.snappedToNewAnchor, true);
  assert.equal(snapAtNeighbor.outputCents, 4900);
  assert.equal(snapAtNeighbor.anchorCents, 4900);
  assert.equal(snapAtNeighbor.dualCents, null);

  // Mit Überlappung (r = 65¢ > 50¢ in 12-TET): Überlappungszone 4835..4865
  const soloBeforeOverlap = resolveLooseSnap({
    bentCents: 4820,
    anchorCents: 4800,
    division: div12,
    snapRadiusCents: 65,
  });
  assert.equal(soloBeforeOverlap.snapped, false);
  assert.equal(soloBeforeOverlap.dualCents, null);

  for (const cents of [4835, 4850, 4865]) {
    const overlap = resolveLooseSnap({
      bentCents: cents,
      anchorCents: 4800,
      division: div12,
      snapRadiusCents: 65,
    });
    assert.equal(overlap.snapped, false);
    assert.equal(overlap.snappedToNewAnchor, false);
    assert.equal(overlap.outputCents, cents);
    assert.equal(overlap.dualCents, 4900);
  }

  const exitOverlap = resolveLooseSnap({
    bentCents: 4866,
    anchorCents: 4800,
    division: div12,
    snapRadiusCents: 65,
  });
  assert.equal(exitOverlap.snapped, true);
  assert.equal(exitOverlap.snappedToNewAnchor, true);
  assert.equal(exitOverlap.outputCents, 4900);
  assert.equal(exitOverlap.anchorCents, 4900);
  assert.equal(exitOverlap.dualCents, null);
});

test('resolveOvertoneBend meldet dualCents in überlappenden Bend-Zonen (auf- und abwärts)', () => {
  const nodes = buildOvertoneNodes({ rootCents: 2400, minPartial: 1, maxPartial: 16 });
  // Zwischen Oberton 1 (2400¢) und Oberton 2 (3600¢): gap = 1200¢
  // bendRatioUp = 0.7 -> maxBendUp = 840¢ (bis 3240¢)
  // bendRatioDown = 0.6 -> maxBendDown = 720¢ (ab 2880¢)
  // Überlappungszone: 2880..3240¢

  const upSolo = resolveOvertoneBend({
    rawCents: 2800,
    anchorIndex: 0,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(upSolo.snapped, false);
  assert.equal(upSolo.dualCents, null);

  const upOverlap = resolveOvertoneBend({
    rawCents: 3000,
    anchorIndex: 0,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(upOverlap.snapped, false);
  assert.equal(upOverlap.snappedToNewAnchor, false);
  assert.equal(upOverlap.dualCents, 3600);

  const upSnap = resolveOvertoneBend({
    rawCents: 3250,
    anchorIndex: 0,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(upSnap.snapped, true);
  assert.equal(upSnap.snappedToNewAnchor, true);
  assert.equal(upSnap.anchorIndex, 1);
  assert.equal(upSnap.dualCents, null);

  // Abwärts von Oberton 2 (3600¢): solo bei 3300¢, Überlappung bei 3000¢, Snap bei 2870¢
  const downSolo = resolveOvertoneBend({
    rawCents: 3300,
    anchorIndex: 1,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(downSolo.snapped, false);
  assert.equal(downSolo.dualCents, null);

  const downOverlap = resolveOvertoneBend({
    rawCents: 3000,
    anchorIndex: 1,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(downOverlap.snapped, false);
  assert.equal(downOverlap.snappedToNewAnchor, false);
  assert.equal(downOverlap.dualCents, 2400);

  const downSnap = resolveOvertoneBend({
    rawCents: 2870,
    anchorIndex: 1,
    overtoneNodes: nodes,
    bendRatioUp: 0.7,
    bendRatioDown: 0.6,
    snapEnabled: true,
  });
  assert.equal(downSnap.snapped, true);
  assert.equal(downSnap.snappedToNewAnchor, true);
  assert.equal(downSnap.anchorIndex, 0);
  assert.equal(downSnap.dualCents, null);
});
