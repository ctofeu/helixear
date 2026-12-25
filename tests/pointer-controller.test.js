import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS, buildOvertoneNodes } from '../public/src/core/tuning.js';
import { centsToSpiralPoint, computeSpiralLayout } from '../public/src/ui/spiral-geometry.js';
import { PointerController } from '../public/src/input/pointer-controller.js';

function createMockCanvas(rect) {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    removeEventListener(type, fn) {
      if (listeners.get(type) === fn) {
        listeners.delete(type);
      }
    },
    setPointerCapture() {},
    getBoundingClientRect() {
      return rect;
    },
    listeners,
  };
}

function makePointerEvent(pointerId, clientX, clientY) {
  return {
    pointerId,
    clientX,
    clientY,
    preventDefault() {},
  };
}

test('PointerController skaliert Koordinaten sauber wenn rect.width/height != layout.width/height', () => {
  const layout = computeSpiralLayout({ width: 500, height: 500, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });
  // Simuliert CSS-skaliertes Canvas (z. B. 250x250 DOM-Pixel bei 500x500 Layout-Einheiten + Offset)
  const rect = { left: 40, top: 20, width: 250, height: 250 };
  const canvas = createMockCanvas(rect);
  const events = [];

  const ctrl = new PointerController(canvas, {
    getLayout: () => layout,
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    getInputConfig: () => ({ snapEnabled: true, looseSnap: false, snapRadiusCents: 35 }),
    onVoiceStart: (ev) => events.push({ kind: 'start', ...ev }),
    onVoiceMove: (ev) => events.push({ kind: 'move', ...ev }),
    onVoiceEnd: (ev) => events.push({ kind: 'end', ...ev }),
  });

  const targetCents = 4800; // C4
  const pt = centsToSpiralPoint(targetCents, layout);
  const clientX = rect.left + (pt.x / layout.width) * rect.width;
  const clientY = rect.top + (pt.y / layout.height) * rect.height;

  ctrl.handlePointerDown(makePointerEvent(1, clientX, clientY));
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'start');
  assert.ok(Math.abs(events[0].x - pt.x) < 1e-6);
  assert.ok(Math.abs(events[0].y - pt.y) < 1e-6);
  assert.equal(events[0].outputCents, 4800);

  ctrl.destroy();
});

test('PointerController hat bei Legerem Snap über 8+ Halbtöne keinen kumulativen Drift', () => {
  const layout = computeSpiralLayout({ width: 480, height: 480, minOctave: 2, maxOctave: 6, turnsPerOctave: 1 });
  const rect = { left: 0, top: 0, width: layout.width, height: layout.height };
  const canvas = createMockCanvas(rect);
  let lastEvent = null;

  const ctrl = new PointerController(canvas, {
    getLayout: () => layout,
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    getInputConfig: () => ({ snapEnabled: true, looseSnap: true, snapRadiusCents: 35 }),
    onVoiceStart: (ev) => { lastEvent = ev; },
    onVoiceMove: (ev) => { lastEvent = ev; },
    onVoiceEnd: () => {},
  });

  const startPt = centsToSpiralPoint(4800, layout);
  ctrl.handlePointerDown(makePointerEvent(7, startPt.x, startPt.y));
  assert.equal(lastEvent.outputCents, 4800);

  // In 10¢-Schritten über 9 Halbtöne (4800 -> 5700 = A4) ziehen
  for (let c = 4810; c <= 5700; c += 10) {
    const pt = centsToSpiralPoint(c, layout);
    ctrl.handlePointerMove(makePointerEvent(7, pt.x, pt.y));
  }

  assert.ok(lastEvent !== null);
  assert.equal(lastEvent.outputCents, 5700, `Erwartet exakt A4 (5700¢), erhalten ${lastEvent.outputCents}`);
  assert.equal(lastEvent.snapped, true);

  ctrl.destroy();
});

test('PointerController verhindert Ping-Pong im Oberton-Modus wenn bendRatioUp + bendRatioDown < 1.0', () => {
  const layout = computeSpiralLayout({ width: 520, height: 520, minCents: 2400, maxCents: 6000, turnsPerOctave: 1 });
  const rect = { left: 0, top: 0, width: layout.width, height: layout.height };
  const canvas = createMockCanvas(rect);
  const overtoneNodes = buildOvertoneNodes({ rootCents: 2400, minPartial: 1, maxPartial: 8 });
  const handoffs = [];
  let lastPrimary = null;

  const ctrl = new PointerController(canvas, {
    getLayout: () => layout,
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    getOvertoneNodes: () => overtoneNodes,
    getInputConfig: () => ({
      snapEnabled: true,
      overtoneBendRatioUp: 0.45,
      overtoneBendRatioDown: 0.35,
    }),
    onVoiceStart: (ev) => {
      if (!ev.isDual) {
        handoffs.push(ev.outputCents);
        lastPrimary = ev;
      }
    },
    onVoiceMove: (ev) => {
      if (!ev.isDual) {
        lastPrimary = ev;
      }
    },
    onVoiceEnd: () => {},
  });

  // Start auf Oberton 1 (2400¢)
  const startPt = centsToSpiralPoint(2400, layout);
  ctrl.handlePointerDown(makePointerEvent(3, startPt.x, startPt.y));
  assert.deepEqual(handoffs, [2400]);

  // Über 45 % von 1200¢ (540¢ -> 2940¢) hinausziehen: bei 2960¢ Snap auf Oberton 2 (3600¢)
  // Weitere kleine Vorwärtsschritte bis 3100¢ dürfen NICHT zurück zu 2400¢ pendeln
  for (const c of [2800, 2960, 2980, 3000, 3050, 3100]) {
    const pt = centsToSpiralPoint(c, layout);
    ctrl.handlePointerMove(makePointerEvent(3, pt.x, pt.y));
    if (c >= 2960) {
      assert.equal(lastPrimary.outputCents, 3600, `Ping-Pong bei ${c}¢: erwartet 3600, erhalten ${lastPrimary.outputCents}`);
    }
  }

  assert.deepEqual(handoffs, [2400, 3600]);
  ctrl.destroy();
});
