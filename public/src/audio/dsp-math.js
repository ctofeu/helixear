import { centsToFrequency } from '../core/tuning.js';

export const MIN_SAFE_FREQ_HZ = 20;
export const MAX_SAFE_FREQ_HZ = 20000;
export const MIN_SAFE_GAIN = 0.0001;

export function clampNumber(value, min, max, fallback = min) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

export function clampFrequency(hz) {
  return clampNumber(hz, MIN_SAFE_FREQ_HZ, MAX_SAFE_FREQ_HZ, 440);
}

export function computeAutoGain(activeVoiceCount, enabled = true) {
  if (!enabled) {
    return 1;
  }
  const count = Number(activeVoiceCount);
  if (!Number.isFinite(count) || count <= 1) {
    return 1;
  }
  return 1 / Math.sqrt(count);
}

export function computeRadialModulation(radialNorm, radialTarget, profile) {
  const r = clampNumber(radialNorm, 0, 1, 0.5);
  const baseCutoff = clampNumber(profile?.filter?.cutoffHz, 40, MAX_SAFE_FREQ_HZ, 2600);
  const baseSubLevel = clampNumber(profile?.subLevel, 0, 1, 0.2);
  const baseOsc2Level = clampNumber(profile?.osc2Level, 0, 1, 0.35);
  const baseOsc2Detune = clampNumber(profile?.osc2DetuneCents, -100, 100, 7);

  if (radialTarget === 'harmonics') {
    const scale = 0.2 + 1.6 * r;
    return {
      radialNorm: r,
      cutoffHz: clampNumber(baseCutoff * Math.pow(1.6, (r - 0.5) * 2), 40, MAX_SAFE_FREQ_HZ, baseCutoff),
      subLevel: clampNumber(baseSubLevel * scale, 0, 1, baseSubLevel),
      osc2Level: clampNumber(baseOsc2Level * scale, 0, 1, baseOsc2Level),
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
    };
  }

  if (radialTarget === 'detune') {
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: clampNumber(baseOsc2Detune + (r - 0.5) * 40, -100, 100, baseOsc2Detune),
      pitchOffsetCents: (r - 0.5) * 24,
    };
  }

  // Default: 'filterCutoff'
  return {
    radialNorm: r,
    cutoffHz: clampNumber(baseCutoff * Math.pow(4, (r - 0.5) * 2), 40, MAX_SAFE_FREQ_HZ, baseCutoff),
    subLevel: baseSubLevel,
    osc2Level: baseOsc2Level,
    osc2DetuneCents: baseOsc2Detune,
    pitchOffsetCents: 0,
  };
}

export function resolveEffectiveProfile(synthState, role = 'answer') {
  if (role === 'prompt' && synthState?.separateTrainingProfiles) {
    return synthState.promptProfile;
  }
  return synthState.answerProfile;
}

export function computeGlidePitch(startCents, targetCents, elapsedSec, glideSec) {
  if (!Number.isFinite(glideSec) || glideSec <= 0 || elapsedSec >= glideSec) {
    return targetCents;
  }
  if (elapsedSec <= 0) {
    return startCents;
  }
  const t = elapsedSec / glideSec;
  return startCents + (targetCents - startCents) * t;
}

export function computeRealPitchSnapshot({ voiceState, nowSec, tuning }) {
  const glidedCents = computeGlidePitch(
    voiceState.glideStartCents,
    voiceState.targetCents,
    nowSec - voiceState.glideStartTime,
    voiceState.glideSec,
  );
  const radialPitchOffsetCents = Number.isFinite(voiceState.radialPitchOffsetCents)
    ? voiceState.radialPitchOffsetCents
    : 0;
  const vibDepth = Math.max(0, Number(voiceState.vibratoDepthCents) || 0);
  const vibRate = Math.max(0, Number(voiceState.vibratoRateHz) || 0);
  const vibratoOffsetCents = vibDepth > 0 && vibRate > 0
    ? Math.sin(2 * Math.PI * vibRate * Math.max(0, nowSec - voiceState.voiceStartTime)) * vibDepth
    : 0;

  const realCents = glidedCents + radialPitchOffsetCents + vibratoOffsetCents;
  const realHz = centsToFrequency(realCents, tuning);

  return {
    glidedCents,
    vibratoOffsetCents,
    radialPitchOffsetCents,
    realCents,
    realHz,
  };
}
