import test from 'node:test';
import assert from 'node:assert/strict';
import { DoubleTapDetector } from '../public/src/input/double-tap.js';

test('DoubleTapDetector erkennt schnellen Einzel-Doppeltipp', () => {
  const det = new DoubleTapDetector({ maxDelayMs: 320, maxDistancePx: 32, maxTapDurationMs: 240, maxMovePx: 18 });

  det.onPointerDown({ pointerId: 1, x: 100, y: 100, timeMs: 0, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 102, y: 101, timeMs: 80 }), false);

  det.onPointerDown({ pointerId: 1, x: 105, y: 102, timeMs: 220, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 105, y: 102, timeMs: 290 }), true);
});

test('DoubleTapDetector lehnt langsame, entfernte, gezogene und Multitouch-Gesten ab', () => {
  const det = new DoubleTapDetector({ maxDelayMs: 320, maxDistancePx: 32, maxTapDurationMs: 240, maxMovePx: 18 });

  // Zu langsam
  det.onPointerDown({ pointerId: 1, x: 10, y: 10, timeMs: 0, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 10, y: 10, timeMs: 50 }), false);
  det.onPointerDown({ pointerId: 1, x: 10, y: 10, timeMs: 500, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 10, y: 10, timeMs: 560 }), false);

  // Zu weit entfernt
  det.onPointerDown({ pointerId: 1, x: 100, y: 100, timeMs: 620, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 100, y: 100, timeMs: 680 }), false);

  // Drag / Glide
  det.reset();
  det.onPointerDown({ pointerId: 1, x: 100, y: 100, timeMs: 0, activeCount: 1 });
  det.onPointerMove({ pointerId: 1, x: 140, y: 100 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 140, y: 100, timeMs: 80 }), false);
  det.onPointerDown({ pointerId: 1, x: 140, y: 100, timeMs: 160, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 140, y: 100, timeMs: 210 }), false);

  // Multitouch-Akkord (2 Finger gleichzeitig)
  det.reset();
  det.onPointerDown({ pointerId: 1, x: 100, y: 100, timeMs: 0, activeCount: 1 });
  assert.equal(det.onPointerUp({ pointerId: 1, x: 100, y: 100, timeMs: 60 }), false);
  det.onPointerDown({ pointerId: 2, x: 105, y: 100, timeMs: 120, activeCount: 2 });
  assert.equal(det.onPointerUp({ pointerId: 2, x: 105, y: 100, timeMs: 180 }), false);
});
