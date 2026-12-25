import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWaveformPeak, findRisingZeroCrossing } from '../public/src/ui/oscilloscope.js';
import { SynthEngine } from '../public/src/audio/engine.js';
import { createDefaultState } from '../public/src/core/state.js';

test('computeWaveformPeak und findRisingZeroCrossing arbeiten exakt', () => {
  assert.equal(computeWaveformPeak([]), 0);
  assert.equal(computeWaveformPeak(null), 0);
  assert.ok(Math.abs(computeWaveformPeak([-0.2, 0.75, -0.82, 0.1]) - 0.82) < 1e-6);

  const wave = new Float32Array([-0.5, -0.2, 0.1, 0.4, 0.2, -0.3, 0.25, 0.6]);
  assert.equal(findRisingZeroCrossing(wave), 2);
  assert.equal(findRisingZeroCrossing(new Float32Array([0.5, 0.4, 0.3, 0.2])), 0);
  assert.equal(findRisingZeroCrossing(new Float32Array([0.1])), 0);
});

test('SynthEngine.getWaveformSnapshot liefert Live-Buffer mit Analyser und null ohne Analyser', async () => {
  const dummyParam = {
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  };

  // Ohne createAnalyser -> null
  const engineNoAnalyser = new SynthEngine(createDefaultState(), {
    createAudioContext: () => ({
      state: 'running',
      sampleRate: 44100,
      baseLatency: 0.01,
      currentTime: 0,
      destination: { connect() {} },
      async close() {},
      createGain: () => ({ gain: { ...dummyParam }, connect() {}, disconnect() {} }),
      createDynamicsCompressor: () => ({
        threshold: { ...dummyParam },
        knee: { ...dummyParam },
        ratio: { ...dummyParam },
        attack: { ...dummyParam },
        release: { ...dummyParam },
        connect() {},
        disconnect() {},
      }),
    }),
  });
  await engineNoAnalyser.ensureReady();
  assert.equal(engineNoAnalyser.getWaveformSnapshot(), null);
  await engineNoAnalyser.destroy();

  // Mit createAnalyser -> gefüllter Float32Array-Snapshot
  let connectedToAnalyser = false;
  const engineWithAnalyser = new SynthEngine(createDefaultState(), {
    createAudioContext: () => ({
      state: 'running',
      sampleRate: 44100,
      baseLatency: 0.01,
      currentTime: 0,
      destination: { connect() {} },
      async close() {},
      createGain: () => ({
        gain: { ...dummyParam },
        connect(target) {
          if (target && target._isAnalyser) {
            connectedToAnalyser = true;
          }
        },
        disconnect() {},
      }),
      createAnalyser: () => ({
        _isAnalyser: true,
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
        getFloatTimeDomainData(buf) {
          buf[0] = -0.5;
          buf[1] = 0.5;
        },
      }),
      createDynamicsCompressor: () => ({
        threshold: { ...dummyParam },
        knee: { ...dummyParam },
        ratio: { ...dummyParam },
        attack: { ...dummyParam },
        release: { ...dummyParam },
        connect() {},
        disconnect() {},
      }),
    }),
  });
  await engineWithAnalyser.ensureReady();
  assert.equal(connectedToAnalyser, true);
  const snap = engineWithAnalyser.getWaveformSnapshot();
  assert.ok(snap instanceof Float32Array);
  assert.equal(snap.length, 2048);
  assert.equal(snap[0], -0.5);
  assert.equal(snap[1], 0.5);
  await engineWithAnalyser.destroy();
});
