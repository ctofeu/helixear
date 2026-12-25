import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import {
  buildSpiralNodes,
  centsToSpiralPoint,
  computeDraggedCents,
  computeLaneRadialNorm,
  computeSpiralLayout,
  normalizeAngleDelta,
  pointToSpiralHit,
} from '../public/src/ui/spiral-geometry.js';

const EPS = 1e-5;

test('computeSpiralLayout berechnet konsistente Geometrie', () => {
  const layout = computeSpiralLayout({ width: 500, height: 400, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });
  assert.equal(layout.cx, 250);
  assert.equal(layout.cy, 200);
  assert.equal(layout.totalTurns, 4);
  assert.ok(layout.minRadius > 0 && layout.maxRadius > layout.minRadius);
  assert.ok(Math.abs(layout.turnSpacing * 4 - (layout.maxRadius - layout.minRadius)) < EPS);
});

test('centsToSpiralPoint und pointToSpiralHit sind über mehrere Oktaven konsistent', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });

  for (const absCents of [2400, 3000, 3590, 4800, 5200, 5700, 6800, 7200]) {
    const pt = centsToSpiralPoint(absCents, layout);
    assert.equal(pt.inRange, true);
    const hit = pointToSpiralHit(pt.x, pt.y, layout);
    assert.ok(Math.abs(hit.rawCents - absCents) < 0.01, `Erwartet ${absCents}, erhalten ${hit.rawCents}`);
  }

  // Steigender Winkel im Uhrzeigersinn (12 Uhr -> 3 Uhr -> 6 Uhr)
  const pC4 = centsToSpiralPoint(4800, layout);
  const pDs4 = centsToSpiralPoint(5100, layout);
  assert.ok(pDs4.angle > pC4.angle);
  assert.ok(pDs4.x > layout.cx);

  // Windungs-relatives radialNorm: direkt auf der Bahn = 0.5, innere Grenze = 0, äußere Grenze = 1
  for (const cents of [2400, 4800, 6000]) {
    const pt = centsToSpiralPoint(cents, layout);
    assert.ok(Math.abs(computeLaneRadialNorm(pt.radius, cents, layout) - 0.5) < EPS);
    assert.ok(Math.abs(computeLaneRadialNorm(pt.radius - layout.turnSpacing * 0.5, cents, layout) - 0) < EPS);
    assert.ok(Math.abs(computeLaneRadialNorm(pt.radius + layout.turnSpacing * 0.5, cents, layout) - 1) < EPS);
  }
});

test('computeDraggedCents überquert die 12-Uhr-Naht nahtlos und klemmt an Oktavgrenzen', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });

  // Über die Naht vorwärts: knapp vor 12 Uhr (-pi/2 - 0.1) nach knapp nach 12 Uhr (-pi/2 + 0.1)
  const startAngle = -Math.PI / 2 - 0.1;
  const nextAngle = -Math.PI / 2 + 0.1;
  const prevCents = 4800 - (0.1 / (Math.PI * 2)) * 1200;
  const forward = computeDraggedCents({
    prevRawAngle: startAngle,
    nextRawAngle: nextAngle,
    prevRawCents: prevCents,
    layout,
  });
  const expectedForward = prevCents + (0.2 / (Math.PI * 2)) * 1200;
  assert.ok(Math.abs(forward - expectedForward) < EPS);

  // Rückwärts über die Naht
  const backward = computeDraggedCents({
    prevRawAngle: nextAngle,
    nextRawAngle: startAngle,
    prevRawCents: expectedForward,
    layout,
  });
  assert.ok(Math.abs(backward - prevCents) < EPS);

  // Clamping an oberer und unterer Grenze
  const clampedHigh = computeDraggedCents({
    prevRawAngle: 0,
    nextRawAngle: Math.PI / 2,
    prevRawCents: 7150,
    layout,
  });
  assert.equal(clampedHigh, 7200);

  const clampedLow = computeDraggedCents({
    prevRawAngle: Math.PI / 2,
    nextRawAngle: 0,
    prevRawCents: 2450,
    layout,
  });
  assert.equal(clampedLow, 2400);

  assert.ok(Math.abs(normalizeAngleDelta(Math.PI * 2 - 0.1) - -0.1) < EPS);
});

test('buildSpiralNodes erzeugt erwartete Knotenanzahl für 12-TET und 17-TET', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });

  const nodes12 = buildSpiralNodes(PRESET_DIVISIONS['12-tet'], layout);
  // 4 Oktaven * 12 + Endknoten C6 = 49
  assert.equal(nodes12.length, 49);
  assert.equal(nodes12.filter((n) => n.isRoot).length, 5);
  assert.equal(nodes12[0].label, 'C');
  assert.equal(nodes12[0].octave, 2);
  assert.equal(nodes12[48].octave, 6);

  const nodes17 = buildSpiralNodes(PRESET_DIVISIONS['17-tet'], layout);
  // 4 Oktaven * 17 + Endknoten 0/17 auf Oktave 6 = 69
  assert.equal(nodes17.length, 69);
  assert.equal(nodes17.filter((n) => n.isRoot).length, 5);
});

test('computeSpiralLayout unterstützt beliebige minCents/maxCents (z. B. Hz-Bereich) und Naturton-Knoten', () => {
  // A2 (110 Hz = 3300¢) bis A5 (880 Hz = 6900¢) = 3.0 Drehungen
  const hzLayout = computeSpiralLayout({ width: 500, height: 500, minCents: 3300, maxCents: 6900, turnsPerOctave: 1 });
  assert.ok(Math.abs(hzLayout.totalTurns - 3.0) < EPS);

  for (const cents of [3300, 4200, 4800, 5700, 6900]) {
    const pt = centsToSpiralPoint(cents, hzLayout);
    const hit = pointToSpiralHit(pt.x, pt.y, hzLayout);
    assert.ok(Math.abs(hit.rawCents - cents) < 0.05, `Erwartet ${cents}, erhalten ${hit.rawCents}`);
  }

  const overtoneNodes = buildSpiralNodes(PRESET_DIVISIONS['12-tet'], hzLayout, {
    enabled: true,
    rootCents: 3300,
    count: 10,
  });
  assert.ok(overtoneNodes.length >= 6);
  assert.equal(overtoneNodes[0].partial, 1);
  assert.equal(overtoneNodes[0].isRoot, true);
  assert.ok(overtoneNodes[0].intensity > overtoneNodes[overtoneNodes.length - 1].intensity);
});
