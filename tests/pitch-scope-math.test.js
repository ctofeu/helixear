import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import {
  MAX_CUTOFF_HZ,
  MIN_CUTOFF_HZ,
  PitchHistoryBuffer,
  computeLiveDeviation,
  computeScopeViewport,
  cutoffSliderToHz,
  hzToCutoffSlider,
  mapSampleToScopeCoords,
} from '../public/src/ui/pitch-scope-math.js';

const EPS = 1e-6;

test('cutoffSliderToHz und hzToCutoffSlider sind logarithmische Umkehrfunktionen', () => {
  assert.ok(Math.abs(cutoffSliderToHz(0) - MIN_CUTOFF_HZ) < EPS);
  assert.ok(Math.abs(cutoffSliderToHz(1) - MAX_CUTOFF_HZ) < EPS);
  assert.equal(hzToCutoffSlider(MIN_CUTOFF_HZ), 0);
  assert.ok(Math.abs(hzToCutoffSlider(MAX_CUTOFF_HZ) - 1) < EPS);

  for (const hz of [80, 320, 1200, 2600, 8000, 16000]) {
    const norm = hzToCutoffSlider(hz);
    assert.ok(Math.abs(cutoffSliderToHz(norm) - hz) < 0.01);
  }
});

test('PitchHistoryBuffer prunt nach windowMs, begrenzt maxSamples und leert sauber', () => {
  const buf = new PitchHistoryBuffer({ windowMs: 1000, maxSamples: 3 });
  buf.pushSample(0, [{ id: 'v1', realCents: 4800, realHz: 261.6 }]);
  buf.pushSample(400, [{ id: 'v1', realCents: 4900, realHz: 277.2 }]);
  buf.pushSample(800, [{ id: 'v1', realCents: 5000, realHz: 293.7 }]);
  buf.pushSample(900, [{ id: 'v1', realCents: 5100, realHz: 311.1 }]);

  // maxSamples = 3 -> ältestes (0ms) entfernt
  assert.equal(buf.getSamples(900).length, 3);
  assert.equal(buf.getSamples(900)[0].timeMs, 400);

  // windowMs = 1000 -> bei 1600ms ist alles < 600ms weg
  assert.equal(buf.getSamples(1600).length, 2);
  assert.equal(buf.getSamples(1600)[0].timeMs, 800);

  buf.clear();
  assert.equal(buf.getSamples(1600).length, 0);
});

test('computeScopeViewport hält Mindest-Spanne, erweitert bei Glide und nutzt Fallback', () => {
  const empty = computeScopeViewport({ samples: [], referenceCents: null, minSpanCents: 240 });
  assert.equal(empty.spanCents, 240);
  assert.ok(empty.minCents < 5700 && empty.maxCents > 5700);

  const narrow = computeScopeViewport({
    samples: [{ timeMs: 100, voices: [{ realCents: 4800 }] }],
    referenceCents: 4820,
    minSpanCents: 240,
    paddingCents: 40,
  });
  assert.equal(narrow.spanCents, 240);

  const wide = computeScopeViewport({
    samples: [
      { timeMs: 0, voices: [{ realCents: 4800 }] },
      { timeMs: 500, voices: [{ realCents: 6000 }] },
    ],
    referenceCents: 5500,
    minSpanCents: 240,
    paddingCents: 40,
  });
  assert.ok(wide.minCents <= 4760 && wide.maxCents >= 6040);
});

test('mapSampleToScopeCoords bildet Zeit nach rechts und höhere Tonhöhe nach oben ab', () => {
  const padding = { top: 10, right: 10, bottom: 20, left: 50 };
  const older = mapSampleToScopeCoords({
    timeMs: 1000,
    cents: 4800,
    nowMs: 2000,
    windowMs: 1000,
    width: 300,
    height: 150,
    minCents: 4800,
    maxCents: 6000,
    padding,
  });
  const newerHigher = mapSampleToScopeCoords({
    timeMs: 2000,
    cents: 6000,
    nowMs: 2000,
    windowMs: 1000,
    width: 300,
    height: 150,
    minCents: 4800,
    maxCents: 6000,
    padding,
  });

  assert.ok(Math.abs(older.x - 50) < EPS);
  assert.ok(Math.abs(older.y - 130) < EPS);
  assert.ok(Math.abs(newerHigher.x - 290) < EPS);
  assert.ok(Math.abs(newerHigher.y - 10) < EPS);
});

test('computeLiveDeviation ermittelt Abweichung gegen Zielton oder nächsten Knoten', () => {
  const devAuto = computeLiveDeviation({
    activeVoice: { realCents: 5718, realHz: 444.6 },
    division: PRESET_DIVISIONS['12-tet'],
  });
  assert.equal(devAuto.refCents, 5700);
  assert.equal(devAuto.refLabel, 'A4');
  assert.ok(Math.abs(devAuto.deviationCents - 18) < EPS);

  const devExplicit = computeLiveDeviation({
    activeVoice: { realCents: 5525, realHz: 397.7 },
    explicitReferenceCents: 5500,
    division: PRESET_DIVISIONS['12-tet'],
  });
  assert.equal(devExplicit.refCents, 5500);
  assert.ok(Math.abs(devExplicit.deviationCents - 25) < EPS);

  assert.equal(computeLiveDeviation({ activeVoice: null }), null);
});
