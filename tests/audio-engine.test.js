import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import { SynthEngine } from '../public/src/audio/engine.js';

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
    if (value <= 0) {
      throw new RangeError('exponentialRampToValueAtTime target must be positive');
    }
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

class MockAudioNode {
  constructor(ctx, kind) {
    this.ctx = ctx;
    this.kind = kind;
    this.connections = new Set();
    this.disconnected = false;
  }

  connect(target) {
    this.connections.add(target);
    return target;
  }

  disconnect(target) {
    if (target) {
      this.connections.delete(target);
      return;
    }
    this.connections.clear();
    this.disconnected = true;
  }
}

class MockGainNode extends MockAudioNode {
  constructor(ctx) {
    super(ctx, 'gain');
    this.gain = new MockAudioParam(1);
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  constructor(ctx) {
    super(ctx, 'filter');
    this.type = 'lowpass';
    this.frequency = new MockAudioParam(350);
    this.Q = new MockAudioParam(1);
  }
}

class MockCompressorNode extends MockAudioNode {
  constructor(ctx) {
    super(ctx, 'compressor');
    this.threshold = new MockAudioParam(-24);
    this.knee = new MockAudioParam(30);
    this.ratio = new MockAudioParam(12);
    this.attack = new MockAudioParam(0.003);
    this.release = new MockAudioParam(0.25);
  }
}

class MockOscillatorNode extends MockAudioNode {
  constructor(ctx) {
    super(ctx, 'oscillator');
    this.type = 'sine';
    this.frequency = new MockAudioParam(440);
    this.detune = new MockAudioParam(0);
    this.startedAt = null;
    this.stoppedAt = null;
    this.onended = null;
  }

  start(time = 0) {
    this.startedAt = time;
  }

  stop(time = 0) {
    this.stoppedAt = time;
  }
}

class MockAudioContext {
  constructor(options = {}) {
    this.options = options;
    this.state = 'suspended';
    this.sampleRate = 48000;
    this.baseLatency = 0.005;
    this.currentTime = 1.0;
    this.destination = new MockAudioNode(this, 'destination');
    this.closed = false;
  }

  async resume() {
    this.state = 'running';
  }

  async close() {
    this.closed = true;
    this.state = 'closed';
  }

  createGain() {
    return new MockGainNode(this);
  }

  createBiquadFilter() {
    return new MockBiquadFilterNode(this);
  }

  createDynamicsCompressor() {
    return new MockCompressorNode(this);
  }

  createOscillator() {
    return new MockOscillatorNode(this);
  }
}

const EPS = 1e-6;

test('SynthEngine initialisiert AudioContext, Limiter-Routing und Polyphonie mit Auto-Gain', async () => {
  const createdContexts = [];
  const state = createDefaultState();
  const engine = new SynthEngine(state, {
    createAudioContext: (opts) => {
      const ctx = new MockAudioContext(opts);
      createdContexts.push(ctx);
      return ctx;
    },
  });

  assert.equal(engine.getTelemetry().ready, false);
  await engine.ensureReady();
  assert.equal(createdContexts.length, 1);
  assert.equal(createdContexts[0].state, 'running');
  assert.equal(createdContexts[0].options.latencyHint, 'interactive');
  assert.equal(engine.voiceBusGain.connections.has(engine.limiter), true);

  engine.noteOn('p1', 4800, { radialNorm: 0.5, role: 'answer' });
  engine.noteOn('p2', 5200, { radialNorm: 0.75, role: 'answer' });
  engine.noteOn('p3', 5500, { radialNorm: 0.25, role: 'answer' });

  const telemetry = engine.getTelemetry();
  assert.equal(telemetry.activeVoiceCount, 3);
  assert.ok(Math.abs(telemetry.autoGainFactor - 1 / Math.sqrt(3)) < EPS);
  assert.ok(Math.abs(engine.voiceBusGain.gain.value - 1 / Math.sqrt(3)) < EPS);
  assert.equal(telemetry.voices.length, 3);

  // Limiter abschalten -> Bypass direkt auf masterGainNode
  state.synth.audio.limiterEnabled = false;
  engine.syncState(state);
  assert.equal(engine.voiceBusGain.connections.has(engine.limiter), false);
  assert.equal(engine.voiceBusGain.connections.has(engine.masterGainNode), true);

  // noteMove & noteOff
  assert.equal(engine.noteMove('p1', 5000, { radialNorm: 0.9, glideSec: 0.2 }), true);
  assert.equal(engine.noteOff('p2'), true);
  assert.equal(engine.getTelemetry().activeVoiceCount, 2);
  assert.ok(Math.abs(engine.getTelemetry().autoGainFactor - 1 / Math.sqrt(2)) < EPS);

  engine.stopAll();
  assert.equal(engine.getTelemetry().activeVoiceCount, 0);
  assert.equal(engine.releasingVoices.size, 0);

  await engine.destroy();
  assert.equal(createdContexts[0].closed, true);
});

test('SynthEngine trennt Vorgabe- und Antwort-Profile und unterstützt playTimedChord & latencyHint-Wechsel', async () => {
  const createdContexts = [];
  const state = createDefaultState();
  state.synth.separateTrainingProfiles = true;
  state.synth.answerProfile.waveform = 'sawtooth';
  state.synth.promptProfile.waveform = 'sine';

  const engine = new SynthEngine(state, {
    createAudioContext: (opts) => {
      const ctx = new MockAudioContext(opts);
      createdContexts.push(ctx);
      return ctx;
    },
  });

  await engine.ensureReady();
  engine.noteOn('ans', 5700, { role: 'answer' });
  engine.noteOn('prm', 6000, { role: 'prompt' });

  assert.equal(engine.activeVoices.get('ans').mainOsc.type, 'sawtooth');
  assert.equal(engine.activeVoices.get('prm').mainOsc.type, 'sine');

  const ids = engine.playTimedChord([4800, 5200, 5500], { durationSec: 0.5, role: 'prompt' });
  assert.equal(ids.length, 3);
  assert.equal(engine.getTelemetry().activeVoiceCount, 5);

  // latencyHint-Wechsel erzeugt neuen AudioContext
  state.synth.audio.latencyHint = 'playback';
  engine.syncState(state);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(createdContexts.length, 2);
  assert.equal(createdContexts[0].closed, true);
  assert.equal(createdContexts[1].options.latencyHint, 'playback');

  await engine.destroy();
});

test('SynthEngine führt radiale Ziele volume und vibratoRate live auf aktiven Stimmen nach', async () => {
  const state = createDefaultState();
  state.input.radialTarget = 'volume';
  state.input.radialAmount = 1;

  const engine = new SynthEngine(state, {
    createAudioContext: (opts) => new MockAudioContext(opts),
  });
  await engine.ensureReady();
  engine.noteOn('v1', 5700, { radialNorm: 0.1 });
  const v = engine.activeVoices.get('v1');
  const lowGain = v.exprGain.gain.value;
  engine.noteMove('v1', Number.NaN, { radialNorm: 0.95 });
  const highGain = v.exprGain.gain.value;
  assert.ok(lowGain < highGain);

  state.input.radialTarget = 'vibratoRate';
  engine.syncState(state);
  engine.noteMove('v1', Number.NaN, { radialNorm: 0 });
  const slowRate = v.lfoOsc.frequency.value;
  engine.noteMove('v1', Number.NaN, { radialNorm: 1 });
  const fastRate = v.lfoOsc.frequency.value;
  assert.ok(slowRate < fastRate);
  assert.ok(v.effectiveVibratoDepthCents > 0);

  await engine.destroy();
});
