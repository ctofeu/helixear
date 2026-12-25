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
  resolvePointerSpiralCents,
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

test('pointToSpiralHit klemmt innen/außen entlang des Fingerwinkels statt auf 12 Uhr zu springen', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });

  // 6 Uhr innerhalb minRadius -> innerste Windung bei 6 Uhr (3000¢ = F#2), nicht 2400¢ (12 Uhr)
  const insideHit = pointToSpiralHit(layout.cx, layout.cy + layout.minRadius * 0.4, layout);
  assert.ok(Math.abs(insideHit.rawCents - 3000) < 0.01, `Erwartet 3000, erhalten ${insideHit.rawCents}`);

  // 6 Uhr außerhalb maxRadius -> äußerste Windung bei 6 Uhr (6600¢ = F#5), nicht 7200¢ (12 Uhr)
  const outsideHit = pointToSpiralHit(layout.cx, layout.cy + layout.maxRadius * 1.15, layout);
  assert.ok(Math.abs(outsideHit.rawCents - 6600) < 0.01, `Erwartet 6600, erhalten ${outsideHit.rawCents}`);
});

test('resolvePointerSpiralCents vermeidet Naht-, Clamping-, Radial- und Grenz-Drift', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });

  // 1. Nahtloses Überqueren der 12-Uhr-Naht
  const beforeSeam = centsToSpiralPoint(4780, layout);
  const afterSeam = centsToSpiralPoint(4820, layout);
  const seamHit = pointToSpiralHit(beforeSeam.x, beforeSeam.y, layout);
  const acrossSeam = resolvePointerSpiralCents({
    x: afterSeam.x,
    y: afterSeam.y,
    prevRawAngle: seamHit.rawAngle,
    prevRawCents: 4780,
    layout,
  });
  assert.ok(Math.abs(acrossSeam - 4820) < 0.05, `Erwartet ~4820, erhalten ${acrossSeam}`);

  // 2. Radiales Springen auf die nächste Windung (C4 -> C5)
  const c4Pt = centsToSpiralPoint(4800, layout);
  const c5Pt = centsToSpiralPoint(6000, layout);
  const c4Hit = pointToSpiralHit(c4Pt.x, c4Pt.y, layout);
  const radialJump = resolvePointerSpiralCents({
    x: c5Pt.x,
    y: c5Pt.y,
    prevRawAngle: c4Hit.rawAngle,
    prevRawCents: 4800,
    layout,
  });
  assert.ok(Math.abs(radialJump - 6000) < 0.05, `Erwartet ~6000, erhalten ${radialJump}`);

  // 3. Kein Clamping-Drift nach Überschreiten von maxCents und Zurückziehen
  const nearMax = centsToSpiralPoint(7180, layout);
  const nearMaxHit = pointToSpiralHit(nearMax.x, nearMax.y, layout);
  const overshot = centsToSpiralPoint(7200, layout);
  // Finger zieht leicht über 12 Uhr hinaus (auf 7200 geclampt), Winkel wandert weiter
  const atAnglePastMax = {
    x: layout.cx + Math.cos(-Math.PI / 2 + 0.15) * layout.maxRadius,
    y: layout.cy + Math.sin(-Math.PI / 2 + 0.15) * layout.maxRadius,
  };
  const clampedCents = resolvePointerSpiralCents({
    x: atAnglePastMax.x,
    y: atAnglePastMax.y,
    prevRawAngle: nearMaxHit.rawAngle,
    prevRawCents: 7180,
    layout,
  });
  assert.ok(clampedCents <= 7200 + EPS);
  const backPt = centsToSpiralPoint(7100, layout);
  const reversed = resolvePointerSpiralCents({
    x: backPt.x,
    y: backPt.y,
    prevRawAngle: pointToSpiralHit(overshot.x, overshot.y, layout).rawAngle,
    prevRawCents: 7200,
    layout,
  });
  assert.ok(Math.abs(reversed - 7100) < 0.05, `Erwartet ~7100, erhalten ${reversed}`);

  // 4. Hysterese an der Windungsgrenze: minimales Zittern über 0.50 * turnSpacing flackert nicht
  const justPastMidRadius = c4Pt.radius + layout.turnSpacing * 0.52;
  const jitterPt = { x: layout.cx, y: layout.cy - justPastMidRadius };
  const heldTurn = resolvePointerSpiralCents({
    x: jitterPt.x,
    y: jitterPt.y,
    prevRawAngle: c4Hit.rawAngle,
    prevRawCents: 4800,
    layout,
  });
  assert.ok(Math.abs(heldTurn - 4800) < 0.05, `Hysterese sollte Windung halten (erhalten ${heldTurn})`);
});
