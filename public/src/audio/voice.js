import { centsToFrequency } from '../core/tuning.js';
import {
  MIN_SAFE_GAIN,
  applyExpressionModulations,
  clampFrequency,
  clampNumber,
  computeGlidePitch,
  computeRadialModulation,
  computeRealPitchSnapshot,
} from './dsp-math.js';

const MAIN_GAIN_SCALE = 0.6;
const AUX_GAIN_SCALE = 0.45;
const PARAM_TIME_CONSTANT_SEC = 0.015;

function cloneProfile(profile) {
  return {
    ...profile,
    adsr: { ...profile.adsr },
    filter: { ...profile.filter },
  };
}

function holdOrCancelParam(param, now, fallbackValue) {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now);
    return;
  }
  const current = Number.isFinite(param.value) ? param.value : fallbackValue;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
}

export class SynthVoice {
  constructor({
    ctx,
    destination,
    id,
    role = 'answer',
    absCents,
    radialNorm = 0.5,
    radialTarget = 'filterCutoff',
    radialAmount = 0.5,
    expressionPads = [],
    armPitchSpanCents = 1200,
    profile,
    tuning,
    sampleEntry = null,
    startTime = ctx.currentTime,
    onEnded = null,
  }) {
    this.ctx = ctx;
    this.destination = destination;
    this.id = id;
    this.role = role;
    this.tuning = { ...tuning };
    this.radialTarget = radialTarget;
    this.radialAmount = clampNumber(radialAmount, 0, 1, 0.5);
    this.expressionPads = Array.isArray(expressionPads) ? expressionPads.map((p) => ({ ...p })) : [];
    this.armPitchSpanCents = clampNumber(armPitchSpanCents, 100, 4800, 1200);
    this.profile = cloneProfile(profile);
    this.onEnded = onEnded;

    this.releasing = false;
    this.disposed = false;
    this._endTimer = null;

    const baseMod = computeRadialModulation(
      radialNorm,
      this.radialTarget,
      this.profile,
      this.radialAmount,
      { armPitchSpanCents: this.armPitchSpanCents },
    );
    const initialMod = applyExpressionModulations(
      baseMod,
      this.expressionPads,
      this.profile,
      { armPitchSpanCents: this.armPitchSpanCents },
    );
    this.radialNorm = initialMod.radialNorm;
    this.radialPitchOffsetCents = initialMod.pitchOffsetCents;
    this.effectiveVibratoRateHz = initialMod.vibratoRateHz;
    this.effectiveVibratoDepthCents = initialMod.vibratoDepthCents;
    this.effectiveVolumeGain = initialMod.volumeGain;

    this.voiceStartTime = startTime;
    this.glideStartCents = absCents;
    this.targetCents = absCents;
    this.glideStartTime = startTime;
    this.glideSec = 0;

    this.useSample = Boolean(
      this.profile.sourceType === 'sample'
      && sampleEntry?.buffer
      && typeof ctx.createBufferSource === 'function',
    );
    this.sampleBaseHz = this.useSample
      ? clampFrequency(centsToFrequency(sampleEntry.baseCents ?? 4800, this.tuning))
      : 261.625565;

    const mainFreq = this._computeMainFreq(absCents);

    this.filter = ctx.createBiquadFilter();
    this.filter.type = this.profile.filter.type;
    this.filter.frequency.setValueAtTime(initialMod.cutoffHz, startTime);
    this.filter.Q.setValueAtTime(clampNumber(this.profile.filter.q, 0.1, 30, 1.2), startTime);

    this.envGain = ctx.createGain();
    this.envGain.gain.setValueAtTime(MIN_SAFE_GAIN, startTime);

    this.exprGain = ctx.createGain();
    this.exprGain.gain.setValueAtTime(this.effectiveVolumeGain, startTime);

    this.mainGain = ctx.createGain();
    this.mainGain.gain.setValueAtTime(this.useSample ? 0.95 : MAIN_GAIN_SCALE, startTime);

    this.subGain = ctx.createGain();
    this.subGain.gain.setValueAtTime(initialMod.subLevel * AUX_GAIN_SCALE, startTime);

    this.osc2Gain = ctx.createGain();
    this.osc2Gain.gain.setValueAtTime(
      this.profile.osc2Enabled ? initialMod.osc2Level * AUX_GAIN_SCALE : 0,
      startTime,
    );

    this.lfoOsc = ctx.createOscillator();
    this.lfoOsc.type = 'sine';
    this.lfoOsc.frequency.setValueAtTime(this.effectiveVibratoRateHz, startTime);

    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.setValueAtTime(this.effectiveVibratoDepthCents, startTime);

    this.mainOsc = null;
    this.subOsc = null;
    this.osc2 = null;
    this.sampleSource = null;

    if (this.useSample) {
      this.sampleSource = ctx.createBufferSource();
      this.sampleSource.buffer = sampleEntry.buffer;
      if (sampleEntry.loop) {
        this.sampleSource.loop = true;
        if (Number.isFinite(sampleEntry.loopStartSec)) {
          this.sampleSource.loopStart = sampleEntry.loopStartSec;
        }
        if (Number.isFinite(sampleEntry.loopEndSec) && sampleEntry.loopEndSec > 0) {
          this.sampleSource.loopEnd = sampleEntry.loopEndSec;
        }
      }
      const rate = Math.max(0.05, Math.min(16, mainFreq / this.sampleBaseHz));
      this.sampleSource.playbackRate.setValueAtTime(rate, startTime);
      if (this.sampleSource.detune) {
        this.sampleSource.detune.setValueAtTime(this.radialPitchOffsetCents, startTime);
        this.lfoGain.connect(this.sampleSource.detune);
      }
      this.sampleSource.connect(this.mainGain);
      this.mainGain.connect(this.filter);
    } else {
      this.mainOsc = ctx.createOscillator();
      this.mainOsc.type = this.profile.waveform;
      this.mainOsc.frequency.setValueAtTime(mainFreq, startTime);
      this.mainOsc.detune.setValueAtTime(this.radialPitchOffsetCents, startTime);

      this.subOsc = ctx.createOscillator();
      this.subOsc.type = 'sine';
      this.subOsc.frequency.setValueAtTime(clampFrequency(mainFreq * 0.5), startTime);
      this.subOsc.detune.setValueAtTime(this.radialPitchOffsetCents, startTime);

      this.osc2 = ctx.createOscillator();
      this.osc2.type = this.profile.osc2Waveform;
      this.osc2.frequency.setValueAtTime(mainFreq, startTime);
      this.osc2.detune.setValueAtTime(initialMod.osc2DetuneCents + this.radialPitchOffsetCents, startTime);

      this.mainOsc.connect(this.mainGain);
      this.subOsc.connect(this.subGain);
      this.osc2.connect(this.osc2Gain);

      this.mainGain.connect(this.filter);
      this.subGain.connect(this.filter);
      this.osc2Gain.connect(this.filter);

      this.lfoGain.connect(this.mainOsc.detune);
      this.lfoGain.connect(this.subOsc.detune);
      this.lfoGain.connect(this.osc2.detune);
    }

    this.filter.connect(this.envGain);
    this.envGain.connect(this.exprGain);
    this.exprGain.connect(this.destination);

    this.lfoOsc.connect(this.lfoGain);

    // ADSR Attack & Decay
    const attackSec = clampNumber(this.profile.adsr.attackSec, 0.001, 5, 0.015);
    const decaySec = clampNumber(this.profile.adsr.decaySec, 0.005, 5, 0.14);
    const sustain = clampNumber(this.profile.adsr.sustain, 0, 1, 0.72);
    const sustainTarget = Math.max(MIN_SAFE_GAIN, sustain);

    this.envGain.gain.linearRampToValueAtTime(1, startTime + attackSec);
    this.envGain.gain.exponentialRampToValueAtTime(sustainTarget, startTime + attackSec + decaySec);

    if (this.useSample) {
      this.sampleSource.start(startTime);
    } else {
      this.mainOsc.start(startTime);
      this.subOsc.start(startTime);
      this.osc2.start(startTime);
    }
    this.lfoOsc.start(startTime);
  }

  _computeMainFreq(absCents) {
    return clampFrequency(centsToFrequency(absCents, this.tuning));
  }

  _applyFrequencyRamp(targetAbsCents, glideSec, now) {
    const mainTargetHz = this._computeMainFreq(targetAbsCents);
    const currentCents = this.glideStartCents;
    const currentMainHz = this._computeMainFreq(currentCents);

    if (this.useSample && this.sampleSource) {
      const currRate = Math.max(0.05, Math.min(16, currentMainHz / this.sampleBaseHz));
      const nextRate = Math.max(0.05, Math.min(16, mainTargetHz / this.sampleBaseHz));
      holdOrCancelParam(this.sampleSource.playbackRate, now, currRate);
      if (glideSec > 0) {
        this.sampleSource.playbackRate.exponentialRampToValueAtTime(nextRate, now + glideSec);
      } else {
        this.sampleSource.playbackRate.setValueAtTime(nextRate, now);
      }
      return;
    }

    const subTargetHz = clampFrequency(mainTargetHz * 0.5);
    const currentSubHz = clampFrequency(currentMainHz * 0.5);

    for (const [osc, currHz, nextHz] of [
      [this.mainOsc, currentMainHz, mainTargetHz],
      [this.subOsc, currentSubHz, subTargetHz],
      [this.osc2, currentMainHz, mainTargetHz],
    ]) {
      holdOrCancelParam(osc.frequency, now, currHz);
      if (glideSec > 0) {
        osc.frequency.exponentialRampToValueAtTime(nextHz, now + glideSec);
      } else {
        osc.frequency.setValueAtTime(nextHz, now);
      }
    }
  }

  updatePitch(newCents, { glideSec = this.profile.glideSec, now = this.ctx.currentTime } = {}) {
    if (this.disposed) {
      return;
    }
    const clampedGlide = clampNumber(glideSec, 0, 2, 0);
    const currentGlidedCents = computeGlidePitch(
      this.glideStartCents,
      this.targetCents,
      now - this.glideStartTime,
      this.glideSec,
    );

    this.glideStartCents = currentGlidedCents;
    this.targetCents = newCents;
    this.glideStartTime = now;
    this.glideSec = clampedGlide;

    this._applyFrequencyRamp(newCents, clampedGlide, now);
  }

  _applyMod(mod, now) {
    this.radialNorm = mod.radialNorm;
    this.radialPitchOffsetCents = mod.pitchOffsetCents;
    this.effectiveVibratoRateHz = mod.vibratoRateHz;
    this.effectiveVibratoDepthCents = mod.vibratoDepthCents;
    this.effectiveVolumeGain = mod.volumeGain;

    this.filter.frequency.setTargetAtTime(mod.cutoffHz, now, PARAM_TIME_CONSTANT_SEC);
    this.subGain.gain.setTargetAtTime(mod.subLevel * AUX_GAIN_SCALE, now, PARAM_TIME_CONSTANT_SEC);
    this.osc2Gain.gain.setTargetAtTime(
      this.profile.osc2Enabled ? mod.osc2Level * AUX_GAIN_SCALE : 0,
      now,
      PARAM_TIME_CONSTANT_SEC,
    );
    // Detune unabhängig von frequency/Glide über Web-Audio detune-AudioParam anwenden
    if (this.useSample && this.sampleSource) {
      this.sampleSource.detune?.setTargetAtTime(mod.pitchOffsetCents, now, PARAM_TIME_CONSTANT_SEC);
    } else {
      this.mainOsc.detune.setTargetAtTime(mod.pitchOffsetCents, now, PARAM_TIME_CONSTANT_SEC);
      this.subOsc.detune.setTargetAtTime(mod.pitchOffsetCents, now, PARAM_TIME_CONSTANT_SEC);
      this.osc2.detune.setTargetAtTime(mod.osc2DetuneCents + mod.pitchOffsetCents, now, PARAM_TIME_CONSTANT_SEC);
    }
    this.lfoOsc.frequency.setTargetAtTime(this.effectiveVibratoRateHz, now, PARAM_TIME_CONSTANT_SEC);
    this.lfoGain.gain.setTargetAtTime(this.effectiveVibratoDepthCents, now, PARAM_TIME_CONSTANT_SEC);
    this.exprGain.gain.setTargetAtTime(this.effectiveVolumeGain, now, PARAM_TIME_CONSTANT_SEC);
  }

  _recomputeAndApplyMod(radialNorm, now) {
    const baseMod = computeRadialModulation(
      radialNorm,
      this.radialTarget,
      this.profile,
      this.radialAmount,
      { armPitchSpanCents: this.armPitchSpanCents },
    );
    const mod = applyExpressionModulations(
      baseMod,
      this.expressionPads,
      this.profile,
      { armPitchSpanCents: this.armPitchSpanCents },
    );
    this._applyMod(mod, now);
  }

  updateRadial(radialNorm, now = this.ctx.currentTime) {
    if (this.disposed) {
      return;
    }
    this._recomputeAndApplyMod(radialNorm, now);
  }

  updateExpressionPads(expressionPads = [], now = this.ctx.currentTime) {
    if (this.disposed) {
      return;
    }
    this.expressionPads = Array.isArray(expressionPads) ? expressionPads.map((p) => ({ ...p })) : [];
    this._recomputeAndApplyMod(this.radialNorm, now);
  }

  updateProfile(
    newProfile,
    {
      radialTarget = this.radialTarget,
      radialAmount = this.radialAmount,
      expressionPads = this.expressionPads,
      armPitchSpanCents = this.armPitchSpanCents,
      tuning = this.tuning,
      now = this.ctx.currentTime,
    } = {},
  ) {
    if (this.disposed) {
      return;
    }
    this.profile = cloneProfile(newProfile);
    this.radialTarget = radialTarget;
    this.radialAmount = clampNumber(radialAmount, 0, 1, 0.5);
    this.expressionPads = Array.isArray(expressionPads) ? expressionPads.map((p) => ({ ...p })) : [];
    this.armPitchSpanCents = clampNumber(armPitchSpanCents, 100, 4800, 1200);
    this.tuning = { ...tuning };

    if (!this.useSample) {
      this.mainOsc.type = this.profile.waveform;
      this.osc2.type = this.profile.osc2Waveform;
    }
    this.filter.type = this.profile.filter.type;
    this.filter.Q.setTargetAtTime(clampNumber(this.profile.filter.q, 0.1, 30, 1.2), now, PARAM_TIME_CONSTANT_SEC);

    this._recomputeAndApplyMod(this.radialNorm, now);
    this.updatePitch(this.targetCents, { glideSec: 0, now });
  }

  release(now = this.ctx.currentTime) {
    if (this.disposed || this.releasing) {
      return;
    }
    this.releasing = true;

    const releaseSec = clampNumber(this.profile.adsr.releaseSec, 0.005, 10, 0.28);
    const currentGain = Math.max(MIN_SAFE_GAIN, Number.isFinite(this.envGain.gain.value) ? this.envGain.gain.value : 0.5);

    holdOrCancelParam(this.envGain.gain, now, currentGain);
    this.envGain.gain.exponentialRampToValueAtTime(MIN_SAFE_GAIN, now + releaseSec);

    const stopAt = now + releaseSec + 0.03;
    const primarySource = this.useSample ? this.sampleSource : this.mainOsc;
    if (this.useSample) {
      this.sampleSource?.stop(stopAt);
    } else {
      this.mainOsc.stop(stopAt);
      this.subOsc.stop(stopAt);
      this.osc2.stop(stopAt);
    }
    this.lfoOsc.stop(stopAt);

    let finished = false;
    const finish = () => {
      if (finished) {
        return;
      }
      finished = true;
      this._dispose();
      if (typeof this.onEnded === 'function') {
        this.onEnded(this.id, this);
      }
    };

    if (primarySource) {
      primarySource.onended = finish;
    }
    const timeoutMs = Math.ceil((releaseSec + 0.12) * 1000);
    this._endTimer = setTimeout(finish, timeoutMs);
    if (typeof this._endTimer.unref === 'function') {
      this._endTimer.unref();
    }
  }

  stopImmediate(now = this.ctx.currentTime) {
    if (this.disposed) {
      return;
    }
    this.releasing = true;
    try {
      if (this.useSample) {
        this.sampleSource?.stop(now);
      } else {
        this.mainOsc?.stop(now);
        this.subOsc?.stop(now);
        this.osc2?.stop(now);
      }
      this.lfoOsc?.stop(now);
    } catch {
      // Bereits gestoppte Oszillatoren ignorieren
    }
    this._dispose();
  }

  _dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    if (this._endTimer !== null) {
      clearTimeout(this._endTimer);
      this._endTimer = null;
    }
    for (const node of [
      this.sampleSource,
      this.mainOsc,
      this.subOsc,
      this.osc2,
      this.lfoOsc,
      this.lfoGain,
      this.mainGain,
      this.subGain,
      this.osc2Gain,
      this.filter,
      this.envGain,
      this.exprGain,
    ]) {
      if (!node) {
        continue;
      }
      try {
        node.disconnect();
      } catch {
        // Disconnect-Fehler beim Aufräumen ignorieren
      }
    }
  }

  getTelemetry(now = this.ctx.currentTime) {
    const pitch = computeRealPitchSnapshot({
      voiceState: {
        glideStartCents: this.glideStartCents,
        targetCents: this.targetCents,
        glideStartTime: this.glideStartTime,
        glideSec: this.glideSec,
        radialPitchOffsetCents: this.radialPitchOffsetCents,
        vibratoRateHz: this.effectiveVibratoRateHz,
        vibratoDepthCents: this.effectiveVibratoDepthCents,
        voiceStartTime: this.voiceStartTime,
      },
      nowSec: now,
      tuning: this.tuning,
    });

    return {
      id: this.id,
      role: this.role,
      targetCents: this.targetCents,
      realCents: pitch.realCents,
      realHz: pitch.realHz,
      glidedCents: pitch.glidedCents,
      radialPitchOffsetCents: pitch.radialPitchOffsetCents,
      vibratoOffsetCents: pitch.vibratoOffsetCents,
      volumeGain: this.effectiveVolumeGain,
      radialNorm: this.radialNorm,
      releasing: this.releasing,
    };
  }
}
