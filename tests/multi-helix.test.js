import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import {
  centsToSpiralPoint,
  computeMultiSpiralLayouts,
  pointToMultiSpiralHit,
  pointToSpiralHit,
  resolveHelixConfigs,
} from '../public/src/ui/spiral-geometry.js';
import { PointerController } from '../public/src/input/pointer-controller.js';

const EPS = 1e-4;

test('resolveHelixConfigs verteilt Startwinkel automatisch gleichmäßig und kumuliert Offsets', () => {
  // 1 Helix
  const single = resolveHelixConfigs({ startAngleDeg: 0, extraHelices: [] });
  assert.equal(single.length, 1);
  assert.equal(single[0].startAngleDeg, 0);
  assert.equal(single[0].cumulativeOffsetCents, 0);

  // 2 Helixen: 0° und 180°
  const duo = resolveHelixConfigs({
    startAngleDeg: 0,
    extraHelices: [{ id: 'h1', offsetMode: 'interval', offsetCents: 700, customAngleDeg: null }],
  });
  assert.equal(duo.length, 2);
  assert.equal(duo[0].startAngleDeg, 0);
  assert.equal(duo[1].autoAngleDeg, 180);
  assert.equal(duo[1].startAngleDeg, 180);
  assert.equal(duo[1].cumulativeOffsetCents, 700);

  // 3 Helixen mit Basis-Rotation 45°: 45°, 165°, 285° + kumulative Offsets (+400, +300 -> +700)
  const trio = resolveHelixConfigs({
    startAngleDeg: 45,
    extraHelices: [
      { id: 'h1', offsetMode: 'interval', offsetCents: 400, customAngleDeg: null },
      { id: 'h2', offsetMode: 'cents', offsetCents: 300, customAngleDeg: null },
    ],
  });
  assert.equal(trio.length, 3);
  assert.ok(Math.abs(trio[0].startAngleDeg - 45) < EPS);
  assert.ok(Math.abs(trio[1].startAngleDeg - 165) < EPS);
  assert.ok(Math.abs(trio[2].startAngleDeg - 285) < EPS);
  assert.equal(trio[1].cumulativeOffsetCents, 400);
  assert.equal(trio[2].cumulativeOffsetCents, 700);

  // Manueller Winkel auf Helix 2 überschreibt nur Helix 2; Helix 3 bleibt automatisch
  const custom = resolveHelixConfigs({
    startAngleDeg: 0,
    extraHelices: [
      { id: 'h1', offsetMode: 'cents', offsetCents: 50, customAngleDeg: 90 },
      { id: 'h2', offsetMode: 'cents', offsetCents: 50, customAngleDeg: null },
    ],
  });
  assert.equal(custom[1].isCustomAngle, true);
  assert.equal(custom[1].startAngleDeg, 90);
  assert.equal(custom[2].isCustomAngle, false);
  assert.ok(Math.abs(custom[2].startAngleDeg - 240) < EPS);
});

test('centsToSpiralPoint und pointToSpiralHit sind für rotierte und verschobene Helixen rundtrip-konsistent', () => {
  const layouts = computeMultiSpiralLayouts({
    width: 500,
    height: 500,
    minCents: 2400,
    maxCents: 7200,
    turnsPerOctave: 1,
    startAngleDeg: 90,
    extraHelices: [{ id: 'h1', offsetMode: 'interval', offsetCents: 700, customAngleDeg: null }],
  });

  // Helix 0 (Start 90° = 3 Uhr, Offset 0¢)
  for (const cents of [2400, 3600, 4800, 5700, 7200]) {
    const pt = centsToSpiralPoint(cents, layouts[0]);
    const hit = pointToSpiralHit(pt.x, pt.y, layouts[0]);
    assert.ok(Math.abs(hit.rawCents - cents) < 0.05, `H0 erwartet ${cents}, erhalten ${hit.rawCents}`);
  }

  // Helix 1 (Auto-Start 270° = 9 Uhr, Offset +700¢ -> Bereich 3100..7900)
  for (const cents of [3100, 4300, 5500, 6400, 7900]) {
    const pt = centsToSpiralPoint(cents, layouts[1]);
    const hit = pointToSpiralHit(pt.x, pt.y, layouts[1]);
    assert.ok(Math.abs(hit.rawCents - cents) < 0.05, `H1 erwartet ${cents}, erhalten ${hit.rawCents}`);
  }

  // pointToMultiSpiralHit unterscheidet Helix 0 und Helix 1 sauber
  const p0 = centsToSpiralPoint(4800, layouts[0]);
  const hit0 = pointToMultiSpiralHit(p0.x, p0.y, layouts);
  assert.equal(hit0.helixIndex, 0);
  assert.ok(Math.abs(hit0.rawCents - 4800) < 0.1);

  const p1 = centsToSpiralPoint(5500, layouts[1]);
  const hit1 = pointToMultiSpiralHit(p1.x, p1.y, layouts);
  assert.equal(hit1.helixIndex, 1);
  assert.ok(Math.abs(hit1.rawCents - 5500) < 0.1);
});

test('PointerController snappt auf Doppelhelix mit Viertelton-Abstand (+50¢) je Helix exakt', () => {
  const layouts = computeMultiSpiralLayouts({
    width: 520,
    height: 520,
    minCents: 2400,
    maxCents: 7200,
    turnsPerOctave: 1,
    startAngleDeg: 0,
    extraHelices: [{ id: 'h1', offsetMode: 'cents', offsetCents: 50, customAngleDeg: null }],
  });

  const rect = { left: 0, top: 0, width: 520, height: 520 };
  const canvas = {
    addEventListener() {},
    removeEventListener() {},
    setPointerCapture() {},
    getBoundingClientRect: () => rect,
  };
  const starts = [];

  const ctrl = new PointerController(canvas, {
    getLayout: () => layouts[0],
    getLayouts: () => layouts,
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    getInputConfig: () => ({ snapEnabled: true, looseSnap: false, snapRadiusCents: 35 }),
    onVoiceStart: (ev) => starts.push(ev),
    onVoiceMove: () => {},
    onVoiceEnd: () => {},
  });

  // Tipp auf Helix 0 bei C4 (4800¢)
  const pt0 = centsToSpiralPoint(4800, layouts[0]);
  ctrl.handlePointerDown({ pointerId: 1, clientX: pt0.x, clientY: pt0.y, preventDefault() {} });
  assert.equal(starts[0].helixIndex, 0);
  assert.equal(starts[0].outputCents, 4800);

  // Tipp auf Helix 1 bei C4+50¢ (4850¢)
  const pt1 = centsToSpiralPoint(4850, layouts[1]);
  ctrl.handlePointerDown({ pointerId: 2, clientX: pt1.x, clientY: pt1.y, preventDefault() {} });
  assert.equal(starts[1].helixIndex, 1);
  assert.equal(starts[1].outputCents, 4850);

  ctrl.destroy();
});
