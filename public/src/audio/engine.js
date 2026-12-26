import { computeAutoGain, clampNumber, resolveEffectiveProfile } from './dsp-math.js';
import { SampleBank } from './sample-bank.js';
import { SynthVoice } from './voice.js';

const AUTO_GAIN_TIME_CONSTANT_SEC = 0.02;

function defaultCreateAudioContext(options) {
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx) {
    throw new Error('Web Audio API wird in dieser Umgebung nicht unterstützt.');
  }
  return new Ctx(options);
}

function cloneStateSnapshot(state) {
  return {
    tuning: {
      a4Hz: state.tuning?.a4Hz ?? 440,
      microOffsetCents: state.tuning?.microOffsetCents ?? 0,
      turnsPerOctave: state.tuning?.turnsPerOctave ?? 1,
    },
    input: {
      radialTarget: state.input?.radialTarget ?? 'filterCutoff',
      radialAmount: state.input?.radialAmount ?? 0.5,
      expressionPads: Array.isArray(state.input?.expressionPads)
        ? state.input.expressionPads.map((p) => ({ ...p }))
        : [],
    },
    synth: {
      audio: {
        masterGain: state.synth?.audio?.masterGain ?? 0.75,
        autoGainPolyphony: state.synth?.audio?.autoGainPolyphony ?? true,
        limiterEnabled: state.synth?.audio?.limiterEnabled ?? true,
        latencyHint: state.synth?.audio?.latencyHint ?? 'interactive',
      },
      separateTrainingProfiles: Boolean(state.synth?.separateTrainingProfiles),
      answerProfile: structuredClone(state.synth.answerProfile),
      promptProfile: structuredClone(state.synth.promptProfile),
    },
  };
}

export class SynthEngine {
  constructor(initialState, { createAudioContext = defaultCreateAudioContext, sampleBank = null } = {}) {
    this._createAudioContext = createAudioContext;
    this.sampleBank = sampleBank ?? new SampleBank();
    this.state = cloneStateSnapshot(initialState);

    this.ctx = null;
    this.voiceBusGain = null;
    this.limiter = null;
    this.masterGainNode = null;
    this.analyser = null;
    this._waveformBuffer = null;
    this._byteWaveformBuffer = null;
    this._limiterRouted = null;

    this.activeVoices = new Map();
    this.releasingVoices = new Set();
    this._scheduledTimers = new Set();
    this._timedCounter = 0;
    this._previewSource = null;
  }

  _buildMasterGraph(ctx) {
    const now = ctx.currentTime;
    this.voiceBusGain = ctx.createGain();
    this.voiceBusGain.gain.setValueAtTime(1, now);

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.setValueAtTime(-3, now);
    this.limiter.knee.setValueAtTime(6, now);
    this.limiter.ratio.setValueAtTime(16, now);
    this.limiter.attack.setValueAtTime(0.003, now);
    this.limiter.release.setValueAtTime(0.08, now);

    this.masterGainNode = ctx.createGain();
    this.masterGainNode.gain.setValueAtTime(
      clampNumber(this.state.synth.audio.masterGain, 0, 1, 0.75),
      now,
    );

    this.masterGainNode.connect(ctx.destination);
    if (typeof ctx.createAnalyser === 'function') {
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0;
      this.masterGainNode.connect(this.analyser);
      this._waveformBuffer = new Float32Array(this.analyser.fftSize);
      this._byteWaveformBuffer = new Uint8Array(this.analyser.fftSize);
    } else {
      this.analyser = null;
      this._waveformBuffer = null;
      this._byteWaveformBuffer = null;
    }
    this._limiterRouted = null;
    this._applyLimiterRouting(this.state.synth.audio.limiterEnabled);
  }

  _applyLimiterRouting(enabled) {
    if (!this.voiceBusGain || !this.limiter || !this.masterGainNode) {
      return;
    }
    const wantLimiter = Boolean(enabled);
    if (this._limiterRouted === wantLimiter) {
      return;
    }

    try {
      this.voiceBusGain.disconnect();
    } catch {
      // Ignorieren falls noch nicht verbunden
    }
    try {
      this.limiter.disconnect();
    } catch {
      // Ignorieren falls noch nicht verbunden
    }

    if (wantLimiter) {
      this.voiceBusGain.connect(this.limiter);
      this.limiter.connect(this.masterGainNode);
    } else {
      this.voiceBusGain.connect(this.masterGainNode);
    }
    this._limiterRouted = wantLimiter;
  }

  _updateAutoGain() {
    if (!this.ctx || !this.voiceBusGain) {
      return;
    }
    const factor = computeAutoGain(this.activeVoices.size, this.state.synth.audio.autoGainPolyphony);
    this.voiceBusGain.gain.setTargetAtTime(factor, this.ctx.currentTime, AUTO_GAIN_TIME_CONSTANT_SEC);
  }

  async ensureReady() {
    if (!this.ctx) {
      this.ctx = this._createAudioContext({ latencyHint: this.state.synth.audio.latencyHint });
      this._buildMasterGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
      await this.ctx.resume();
    }
    this._preloadActiveSamples();
    return this.ctx;
  }

  _preloadActiveSamples() {
    if (!this.ctx) {
      return;
    }
    for (const profile of [this.state.synth.answerProfile, this.state.synth.promptProfile]) {
      if (profile?.sourceType === 'sample' && profile.sampleId && profile.sampleId !== 'custom') {
        void this.sampleBank.load(this.ctx, profile.sampleId).catch(() => {});
      }
    }
  }

  async ensureSampleLoaded(sampleId) {
    const ctx = await this.ensureReady();
    if (!sampleId || sampleId === 'custom') {
      return this.sampleBank.getEntry('custom');
    }
    return this.sampleBank.load(ctx, sampleId);
  }

  async loadCustomSample(file, { baseCents = 4800 } = {}) {
    const ctx = await this.ensureReady();
    return this.sampleBank.loadCustomFile(ctx, file, { baseCents });
  }

  get isPreviewing() {
    return Boolean(this._previewSource);
  }

  getWaveformSnapshot() {
    if (!this.analyser || !this._waveformBuffer) {
      return null;
    }
    if (typeof this.analyser.getFloatTimeDomainData === 'function') {
      this.analyser.getFloatTimeDomainData(this._waveformBuffer);
      return this._waveformBuffer;
    }
    if (typeof this.analyser.getByteTimeDomainData === 'function') {
      if (!this._byteWaveformBuffer || this._byteWaveformBuffer.length !== this._waveformBuffer.length) {
        this._byteWaveformBuffer = new Uint8Array(this._waveformBuffer.length);
      }
      this.analyser.getByteTimeDomainData(this._byteWaveformBuffer);
      for (let i = 0; i < this._byteWaveformBuffer.length; i += 1) {
        this._waveformBuffer[i] = (this._byteWaveformBuffer[i] - 128) / 128;
      }
      return this._waveformBuffer;
    }
    return null;
  }

  stopPreview() {
    if (!this._previewSource) {
      return;
    }
    const src = this._previewSource;
    this._previewSource = null;
    try {
      src.onended = null;
      src.stop?.();
    } catch {
      // Bereits gestoppte Preview-Quelle ignorieren
    }
    try {
      src.disconnect?.();
    } catch {
      // Disconnect-Fehler ignorieren
    }
  }

  async previewRawSample(sampleId) {
    const ctx = await this.ensureReady();
    const entry = await this.ensureSampleLoaded(sampleId);
    if (!entry?.buffer || typeof ctx.createBufferSource !== 'function') {
      return null;
    }
    this.stopPreview();

    const src = ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.loop = false;
    src.playbackRate.setValueAtTime(1, ctx.currentTime);
    src.connect(this.masterGainNode);
    this._previewSource = src;
    src.onended = () => {
      if (this._previewSource === src) {
        this._previewSource = null;
      }
      try {
        src.disconnect?.();
      } catch {
        // Ignorieren
      }
    };
    src.start(ctx.currentTime);
    return entry;
  }

  async reconfigureContext() {
    const oldCtx = this.ctx;
    this.stopAll();
    this.stopPreview();
    this.ctx = null;
    this.voiceBusGain = null;
    this.limiter = null;
    this.masterGainNode = null;
    this.analyser = null;
    this._waveformBuffer = null;
    this._byteWaveformBuffer = null;
    this._limiterRouted = null;

    if (oldCtx && typeof oldCtx.close === 'function') {
      await oldCtx.close();
    }
    return this.ensureReady();
  }

  syncState(nextState) {
    const prevLatency = this.state.synth.audio.latencyHint;
    this.state = cloneStateSnapshot(nextState);

    if (!this.ctx) {
      return;
    }

    if (this.state.synth.audio.latencyHint !== prevLatency) {
      void this.reconfigureContext();
      return;
    }

    this._preloadActiveSamples();

    const now = this.ctx.currentTime;
    this.masterGainNode.gain.setTargetAtTime(
      clampNumber(this.state.synth.audio.masterGain, 0, 1, 0.75),
      now,
      AUTO_GAIN_TIME_CONSTANT_SEC,
    );
    this._applyLimiterRouting(this.state.synth.audio.limiterEnabled);
    this._updateAutoGain();

    const armPitchSpanCents = 1200 / clampNumber(this.state.tuning.turnsPerOctave, 0.25, 4, 1);
    for (const voice of this.activeVoices.values()) {
      const profile = resolveEffectiveProfile(this.state.synth, voice.role);
      voice.updateProfile(profile, {
        radialTarget: this.state.input.radialTarget,
        radialAmount: this.state.input.radialAmount,
        expressionPads: this.state.input.expressionPads,
        armPitchSpanCents,
        tuning: this.state.tuning,
        now,
      });
    }
  }

  setExpressionPads(expressionPads = []) {
    const pads = Array.isArray(expressionPads) ? expressionPads.map((p) => ({ ...p })) : [];
    this.state.input.expressionPads = pads;
    if (!this.ctx) {
      return;
    }
    const now = this.ctx.currentTime;
    for (const voice of this.activeVoices.values()) {
      voice.updateExpressionPads(pads, now);
    }
  }

  noteOn(voiceId, absCents, { radialNorm = 0.5, role = 'answer', startTime } = {}) {
    if (!this.ctx || !this.voiceBusGain) {
      return null;
    }
    if (this.activeVoices.has(voiceId)) {
      const previous = this.activeVoices.get(voiceId);
      previous.stopImmediate(this.ctx.currentTime);
      this.activeVoices.delete(voiceId);
    }

    const now = Number.isFinite(startTime) ? startTime : this.ctx.currentTime;
    const profile = resolveEffectiveProfile(this.state.synth, role);
    const sampleEntry = profile.sourceType === 'sample'
      ? this.sampleBank.getEntry(profile.sampleId)
      : null;
    const armPitchSpanCents = 1200 / clampNumber(this.state.tuning.turnsPerOctave, 0.25, 4, 1);
    const voice = new SynthVoice({
      ctx: this.ctx,
      destination: this.voiceBusGain,
      id: voiceId,
      role,
      absCents,
      radialNorm,
      radialTarget: this.state.input.radialTarget,
      radialAmount: this.state.input.radialAmount,
      expressionPads: this.state.input.expressionPads,
      armPitchSpanCents,
      profile,
      tuning: this.state.tuning,
      sampleEntry,
      startTime: now,
      onEnded: (_id, endedVoice) => {
        this.releasingVoices.delete(endedVoice);
      },
    });

    this.activeVoices.set(voiceId, voice);
    this._updateAutoGain();
    return voiceId;
  }

  noteMove(voiceId, absCents, { radialNorm, glideSec } = {}) {
    if (!this.ctx) {
      return false;
    }
    const voice = this.activeVoices.get(voiceId);
    if (!voice) {
      return false;
    }
    const now = this.ctx.currentTime;
    if (Number.isFinite(absCents)) {
      voice.updatePitch(absCents, { glideSec, now });
    }
    if (radialNorm !== undefined) {
      voice.updateRadial(radialNorm, now);
    }
    return true;
  }

  noteOff(voiceId) {
    if (!this.ctx) {
      return false;
    }
    const voice = this.activeVoices.get(voiceId);
    if (!voice) {
      return false;
    }
    this.activeVoices.delete(voiceId);
    this.releasingVoices.add(voice);
    this._updateAutoGain();
    voice.release(this.ctx.currentTime);
    return true;
  }

  playTimedNote(absCents, { durationSec = 0.55, role = 'prompt', radialNorm = 0.5, delaySec = 0 } = {}) {
    if (!this.ctx) {
      return null;
    }
    this._timedCounter += 1;
    const voiceId = `timed-${this._timedCounter}`;
    const safeDelayMs = Math.max(0, Math.round(delaySec * 1000));
    const safeDurationMs = Math.max(20, Math.round(durationSec * 1000));

    const startNote = () => {
      this.noteOn(voiceId, absCents, { radialNorm, role });
      const offTimer = setTimeout(() => {
        this._scheduledTimers.delete(offTimer);
        this.noteOff(voiceId);
      }, safeDurationMs);
      if (typeof offTimer.unref === 'function') {
        offTimer.unref();
      }
      this._scheduledTimers.add(offTimer);
    };

    if (safeDelayMs > 0) {
      const startTimer = setTimeout(() => {
        this._scheduledTimers.delete(startTimer);
        startNote();
      }, safeDelayMs);
      if (typeof startTimer.unref === 'function') {
        startTimer.unref();
      }
      this._scheduledTimers.add(startTimer);
    } else {
      startNote();
    }

    return voiceId;
  }

  playTimedChord(centsList, { durationSec = 0.75, role = 'prompt', radialNorm = 0.5 } = {}) {
    if (!this.ctx || !Array.isArray(centsList)) {
      return [];
    }
    return centsList.map((absCents) => this.playTimedNote(absCents, { durationSec, role, radialNorm }));
  }

  stopAll() {
    this.stopPreview();
    for (const timer of this._scheduledTimers) {
      clearTimeout(timer);
    }
    this._scheduledTimers.clear();

    const now = this.ctx ? this.ctx.currentTime : 0;
    for (const voice of this.activeVoices.values()) {
      voice.stopImmediate(now);
    }
    this.activeVoices.clear();

    for (const voice of this.releasingVoices) {
      voice.stopImmediate(now);
    }
    this.releasingVoices.clear();

    this._updateAutoGain();
  }

  getTelemetry() {
    const now = this.ctx ? this.ctx.currentTime : 0;
    const voices = [];
    for (const voice of this.activeVoices.values()) {
      voices.push(voice.getTelemetry(now));
    }
    return {
      ready: Boolean(this.ctx),
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      sampleRate: this.ctx ? this.ctx.sampleRate : 0,
      baseLatency: this.ctx && Number.isFinite(this.ctx.baseLatency) ? this.ctx.baseLatency : 0,
      latencyHint: this.state.synth.audio.latencyHint,
      activeVoiceCount: this.activeVoices.size,
      autoGainFactor: computeAutoGain(this.activeVoices.size, this.state.synth.audio.autoGainPolyphony),
      limiterEnabled: this.state.synth.audio.limiterEnabled,
      voices,
    };
  }

  async destroy() {
    this.stopAll();
    if (this.ctx && typeof this.ctx.close === 'function') {
      await this.ctx.close();
    }
    this.ctx = null;
    this.voiceBusGain = null;
    this.limiter = null;
    this.masterGainNode = null;
    this.analyser = null;
    this._waveformBuffer = null;
    this._byteWaveformBuffer = null;
    this._limiterRouted = null;
  }
}
