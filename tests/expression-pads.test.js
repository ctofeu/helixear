import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import {
  applyExpressionModulations,
  computeRadialModulation,
  computeRotationPadOffset,
} from '../public/src/audio/dsp-math.js';
import { SynthEngine } from '../public/src/audio/engine.js';
import { PointerController } from '../public/src/input/pointer-controller.js';
import { centsToSpiralPoint, computeMultiSpiralLayouts } from '../public/src/ui/spiral-geometry.js';

class MockAudioParam {
  constructor(initial = 0) {
    this.value = initial;
    this.events = [];
  }

  setValueAtTime(value, time) {
    this.value = value;
    this.events.push({ op: 'setValueAtTime', value, time });
  }

  linearRampToValueAtTime(value, endTime) {
    this.value = value;
    this.events.push({ op: 'linearRampToValueAtTime', value, time: endTime });
  }

  exponentialRampToValueAtTime(value, endTime) {
    this.value = value;
    this.events.push({ op: 'exponentialRampToValueAtTime', value, time: endTime });
  }

  setTargetAtTime(target, startTime, timeConstant) {
    this.value = target;
    this.events.push({ op: 'setTargetAtTime', target, startTime, timeConstant });
  }

  cancelScheduledValues(startTime) {
    this.events.push({ op: 'cancelScheduledValues', startTime });
  }
}

class MockNode {
  connect() {}
  disconnect() {}
}

class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.state = 'running';
    this.destination = new MockNode();
  }

  async resume() {
    this.state = 'running';
  }

  async close() {
    this.state = 'closed';
  }

  createGain() {
    const n = new MockNode();
    n.gain = new MockAudioParam(1);
    return n;
  }

  createBiquadFilter() {
    const n = new MockNode();
    n.type = 'lowpass';
    n.frequency = new MockAudioParam(350);
    n.Q = new MockAudioParam(1);
    return n;
  }

  createDynamicsCompressor() {
    const n = new MockNode();
    n.threshold = new MockAudioParam(-24);
    n.knee = new MockAudioParam(30);
    n.ratio = new MockAudioParam(12);
    n.attack = new MockAudioParam(0.003);
    n.release = new MockAudioParam(0.25);
    return n;
  }

  createOscillator() {
    const n = new MockNode();
    n.type = 'sine';
    n.frequency = new MockAudioParam(440);
    n.detune = new MockAudioParam(0);
    n.start = () => {};
    n.stop = () => {};
    n.onended = null;
    return n;
  }
}

class FakeCanvas {
  constructor(width = 420, height = 420) {
    this.width = width;
    this.height = height;
    this._listeners = new Map();
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) {
      this._listeners.set(type, new Set());
    }
    this._listeners.get(type).add(fn);
  }

  removeEventListener(type, fn) {
    this._listeners.get(type)?.delete(fn);
  }

  setPointerCapture() {}

  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.width, height: this.height };
  }
}

test('computeRadialModulation pitchArm biegt Tonhöhe relativ zum nächsten Helixarm', () => {
  const profile = createDefaultState().synth.answerProfile;
  const center = computeRadialModulation(0.5, 'pitchArm', profile, 1, { armPitchSpanCents: 1200 });
  assert.equal(center.pitchOffsetCents, 0);

  const outerFull = computeRadialModulation(1, 'pitchArm', profile, 1, { armPitchSpanCents: 1200 });
  assert.equal(outerFull.pitchOffsetCents, 1200);

  const outerHalf = computeRadialModulation(1, 'pitchArm', profile, 0.5, { armPitchSpanCents: 1200 });
  assert.equal(outerHalf.pitchOffsetCents, 600);

  const innerTwoTurns = computeRadialModulation(0, 'pitchArm', profile, 1, { armPitchSpanCents: 600 });
  assert.equal(innerTwoTurns.pitchOffsetCents, -600);
});

test('applyExpressionModulations kombiniert mehrere Pads und ist bei leerer Liste ein No-Op', () => {
  const profile = createDefaultState().synth.answerProfile;
  const baseMod = computeRadialModulation(0.5, 'filterCutoff', profile, 0.5);

  assert.equal(applyExpressionModulations(baseMod, [], profile), baseMod);

  const neutral = applyExpressionModulations(
    baseMod,
    [
      { id: 'p1', target: 'rotation', value: 1, amount: 1 },
      { id: 'p2', target: 'filterCutoff', value: 0.5, amount: 1 },
      { id: 'p3', target: 'vibrato', value: 0.5, amount: 1 },
      { id: 'p4', target: 'volume', value: 0.5, amount: 1 },
      { id: 'p5', target: 'pitchArm', value: 0.5, amount: 1 },
    ],
    profile,
  );
  assert.equal(neutral.cutoffHz, baseMod.cutoffHz);
  assert.equal(neutral.vibratoDepthCents, baseMod.vibratoDepthCents);
  assert.equal(neutral.volumeGain, baseMod.volumeGain);
  assert.equal(neutral.pitchOffsetCents, 0);

  const active = applyExpressionModulations(
    baseMod,
    [
      { id: 'p1', target: 'filterCutoff', value: 1, amount: 0.5 },
      { id: 'p2', target: 'vibrato', value: 1, amount: 0.5 },
      { id: 'p3', target: 'volume', value: 0, amount: 1 },
      { id: 'p4', target: 'pitchArm', value: 0.75, amount: 1 },
    ],
    profile,
    { armPitchSpanCents: 1200 },
  );
  assert.ok(active.cutoffHz > baseMod.cutoffHz);
  assert.equal(active.vibratoDepthCents, 30);
  assert.ok(active.volumeGain < 0.2);
  assert.equal(active.pitchOffsetCents, 600);
});

test('computeRotationPadOffset berechnet Transposition und Gegenrotation korrekt', () => {
  assert.deepEqual(computeRotationPadOffset([]), { transposeCents: 0, rotationDeg: 0 });

  const oneTurn = computeRotationPadOffset(
    [{ id: 'rot', target: 'rotation', value: 0.75, amount: 1 }],
    { turnsPerOctave: 1 },
  );
  assert.equal(oneTurn.transposeCents, 600);
  assert.equal(oneTurn.rotationDeg, -180);

  const twoTurns = computeRotationPadOffset(
    [{ id: 'rot', target: 'rotation', value: 0.75, amount: 1 }],
    { turnsPerOctave: 2 },
  );
  assert.equal(twoTurns.transposeCents, 300);
  assert.equal(twoTurns.rotationDeg, -180);

  const combined = computeRotationPadOffset(
    [
      { id: 'r1', target: 'rotation', value: 0.75, amount: 0.5 },
      { id: 'r2', target: 'rotation', value: 0.25, amount: 0.5 },
    ],
    { turnsPerOctave: 1 },
  );
  assert.equal(combined.transposeCents, 0);
  assert.equal(combined.rotationDeg, 0);
});

test('PointerController.refreshActivePointers transponiert einen gehaltenen 3-Finger-Akkord', () => {
  const canvas = new FakeCanvas(420, 420);
  const state = createDefaultState();
  let rotationDeg = 0;

  const getLayouts = () => computeMultiSpiralLayouts({
    width: 420,
    height: 420,
    minCents: state.tuning.minCents,
    maxCents: state.tuning.maxCents,
    turnsPerOctave: state.tuning.turnsPerOctave,
    startAngleDeg: state.tuning.startAngleDeg + rotationDeg,
    extraHelices: [],
  });

  const voices = new Map();
  const ctrl = new PointerController(canvas, {
    getLayout: () => getLayouts()[0],
    getLayouts,
    getDivision: () => PRESET_DIVISIONS['12-tet'],
    getInputConfig: () => ({ snapEnabled: true, looseSnap: false, snapRadiusCents: 35 }),
    onVoiceStart: (ev) => voices.set(ev.pointerId, ev.outputCents),
    onVoiceMove: (ev) => voices.set(ev.pointerId, ev.outputCents),
    onVoiceEnd: (ev) => voices.delete(ev.pointerId),
  });

  const baseLayouts = getLayouts();
  const chordCents = [4800, 5200, 5500]; // C4, E4, G4
  chordCents.forEach((cents, idx) => {
    const pt = centsToSpiralPoint(cents, baseLayouts[0]);
    ctrl.handlePointerDown({
      pointerId: idx + 1,
      clientX: pt.x,
      clientY: pt.y,
      preventDefault() {},
    });
  });

  assert.deepEqual([...voices.values()].sort((a, b) => a - b), [4800, 5200, 5500]);

  // Helix um +200¢ rotieren (-60° bei 1 Drehung/Oktave)
  const { rotationDeg: nextRot } = computeRotationPadOffset(
    [{ id: 'rot', target: 'rotation', value: 0.5 + (200 / 2400), amount: 1 }],
    { turnsPerOctave: 1 },
  );
  rotationDeg = nextRot;
  ctrl.refreshActivePointers();

  assert.deepEqual([...voices.values()].sort((a, b) => a - b), [5000, 5400, 5700]); // D4, F#4, A4
  ctrl.destroy();
});

test('SynthEngine.setExpressionPads moduliert alle aktiven Stimmen und vermeidet doppelte Detune-Anrechnung', async () => {
  const state = createDefaultState();
  state.tuning.turnsPerOctave = 1;
  const engine = new SynthEngine(state, { createAudioContext: () => new MockAudioContext() });
  await engine.ensureReady();

  engine.noteOn('v1', 4800, { radialNorm: 0.5 });
  engine.noteOn('v2', 5500, { radialNorm: 0.5 });

  engine.setExpressionPads([
    { id: 'p1', target: 'pitchArm', value: 1, amount: 0.5 },
    { id: 'p2', target: 'volume', value: 0, amount: 1 },
  ]);

  for (const id of ['v1', 'v2']) {
    const voice = engine.activeVoices.get(id);
    assert.equal(voice.radialPitchOffsetCents, 600);
    assert.ok(Math.abs(voice.effectiveVolumeGain - 0.08) < 1e-6);
  }

  // Bei updatePitch darf radialPitchOffsetCents nicht doppelt auf die Frequenz gerechnet werden
  const v1 = engine.activeVoices.get('v1');
  v1.updatePitch(4800, { glideSec: 0 });
  const lastFreqEvent = v1.mainOsc.frequency.events.at(-1);
  assert.ok(Math.abs(lastFreqEvent.value - 261.625565) < 0.05);
  assert.equal(v1.mainOsc.detune.value, 600);

  await engine.destroy();
});
