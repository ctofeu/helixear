import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAMPLE_CATALOG, SampleBank } from '../public/src/audio/sample-bank.js';
import { SynthEngine } from '../public/src/audio/engine.js';
import { createDefaultState, migrateState } from '../public/src/core/state.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const samplesDir = path.resolve(__dirname, '..', 'public', 'samples');

test('alle MIT-Sample-WAV-Dateien und LICENSE-MIT.txt existieren und enthalten gültige PCM-Signale', async () => {
  const license = await readFile(path.join(samplesDir, 'LICENSE-MIT.txt'), 'utf8');
  assert.match(license, /MIT License/);

  for (const item of SAMPLE_CATALOG) {
    const fileName = path.basename(item.url);
    const buf = await readFile(path.join(samplesDir, fileName));
    assert.ok(buf.length > 44, `${fileName}: zu klein`);
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
    assert.equal(buf.toString('ascii', 8, 12), 'WAVE');
    assert.equal(buf.readUInt16LE(20), 1); // PCM
    assert.equal(buf.readUInt16LE(22), 1); // Mono
    assert.equal(buf.readUInt16LE(34), 16); // 16-bit

    let peak = 0;
    for (let offset = 44; offset + 1 < buf.length; offset += 2) {
      const sample = Math.abs(buf.readInt16LE(offset));
      if (sample > peak) {
        peak = sample;
      }
    }
    assert.ok(peak > 10000, `${fileName}: Signal zu leise (peak=${peak})`);
  }
});

function createSampleAudioParam(initial = 0) {
  return {
    value: initial,
    events: [],
    setValueAtTime(v) { this.value = v; this.events.push(['set', v]); },
    linearRampToValueAtTime(v) { this.value = v; this.events.push(['lin', v]); },
    exponentialRampToValueAtTime(v) { this.value = v; this.events.push(['exp', v]); },
    setTargetAtTime(v) { this.value = v; this.events.push(['target', v]); },
    cancelScheduledValues() {},
    cancelAndHoldAtTime() {},
  };
}

function createSampleMockCtx(createdSources) {
  return {
    state: 'suspended',
    sampleRate: 44100,
    baseLatency: 0.01,
    currentTime: 0,
    destination: { connect() {} },
    async resume() { this.state = 'running'; },
    async close() { this.state = 'closed'; },
    async decodeAudioData() { return { duration: 1.5, sampleRate: 22050 }; },
    createGain() {
      return { gain: createSampleAudioParam(1), connect() {}, disconnect() {} };
    },
    createBiquadFilter() {
      return { type: 'lowpass', frequency: createSampleAudioParam(2600), Q: createSampleAudioParam(1.2), connect() {}, disconnect() {} };
    },
    createDynamicsCompressor() {
      return {
        threshold: createSampleAudioParam(-3),
        knee: createSampleAudioParam(6),
        ratio: createSampleAudioParam(16),
        attack: createSampleAudioParam(0.003),
        release: createSampleAudioParam(0.08),
        connect() {},
        disconnect() {},
      };
    },
    createOscillator() {
      return {
        type: 'sine',
        frequency: createSampleAudioParam(440),
        detune: createSampleAudioParam(0),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
        onended: null,
      };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        playbackRate: createSampleAudioParam(1),
        detune: createSampleAudioParam(0),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
        onended: null,
      };
      createdSources.push(src);
      return src;
    },
  };
}

test('SynthEngine spielt Samples mit korrekter playbackRate und fällt ohne Buffer auf Oszillatoren zurück', async () => {
  const createdSources = [];
  const state = createDefaultState();
  state.synth.answerProfile.sourceType = 'sample';
  state.synth.answerProfile.sampleId = 'piano';
  assert.equal(migrateState(state).synth.answerProfile.sourceType, 'sample');

  const fakeBank = new SampleBank({
    fetchFn: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) }),
  });

  const engine = new SynthEngine(state, {
    createAudioContext: () => createSampleMockCtx(createdSources),
    sampleBank: fakeBank,
  });

  await engine.ensureReady();
  // Vor dem Laden -> Fallback auf Oszillator (kein createBufferSource-Fehler)
  engine.noteOn('v-fallback', 4800);
  engine.noteOff('v-fallback');

  // Nach dem Laden -> echte BufferSource mit playbackRate = 2^(9/12) für A4 (5700¢) vs. C4 (4800¢)
  await engine.ensureSampleLoaded('piano');
  engine.noteOn('v-sample', 5700);
  assert.equal(createdSources.length, 1);
  const expectedRate = Math.pow(2, 9 / 12);
  assert.ok(
    Math.abs(createdSources[0].playbackRate.value - expectedRate) < 1e-4,
    `Erwartet playbackRate ${expectedRate}, erhalten ${createdSources[0].playbackRate.value}`,
  );

  engine.stopAll();
  await engine.destroy();
});

test('strings-c4.wav besitzt nahtlose Loop-Übergänge und previewRawSample spielt das Original direkt ab', async () => {
  const buf = await readFile(path.join(samplesDir, 'strings-c4.wav'));
  const sampleRate = buf.readUInt32LE(24);
  const loopStartIdx = Math.round(0.35 * sampleRate);
  const loopEndIdx = Math.round(1.75 * sampleRate);

  const readSample = (idx) => buf.readInt16LE(44 + idx * 2) / 32767;
  const seamDiff = Math.abs(readSample(loopEndIdx - 1) - readSample(loopStartIdx));
  assert.ok(seamDiff < 0.08, `Harter Sprung am Loop-Punkt (diff=${seamDiff.toFixed(4)})`);

  // Sauberer RMS im Sustain-Bereich
  let sumSq = 0;
  let count = 0;
  for (let i = loopStartIdx; i < loopEndIdx; i += 1) {
    const s = readSample(i);
    sumSq += s * s;
    count += 1;
  }
  const rms = Math.sqrt(sumSq / count);
  assert.ok(rms > 0.12 && rms < 0.55, `Unerwarteter RMS=${rms.toFixed(3)}`);

  // previewRawSample spielt unverändert (loop=false, playbackRate=1) und stopAll stoppt sie sauber
  const createdSources = [];
  let stopped = false;
  const state = createDefaultState();
  const fakeBank = new SampleBank({
    fetchFn: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) }),
  });
  const engine = new SynthEngine(state, {
    createAudioContext: () => {
      const ctx = createSampleMockCtx(createdSources);
      const origCreate = ctx.createBufferSource;
      ctx.createBufferSource = () => {
        const s = origCreate();
        s.stop = () => { stopped = true; };
        return s;
      };
      return ctx;
    },
    sampleBank: fakeBank,
  });

  const entry = await engine.previewRawSample('strings');
  assert.equal(entry.id, 'strings');
  assert.equal(createdSources.length, 1);
  assert.equal(createdSources[0].loop, false);
  assert.equal(createdSources[0].playbackRate.value, 1);

  engine.stopAll();
  assert.equal(stopped, true);
  await engine.destroy();
});
