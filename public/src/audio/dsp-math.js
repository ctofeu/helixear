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

export function computeRadialModulation(
  radialNorm,
  radialTarget,
  profile,
  radialAmount = 0.5,
  { armPitchSpanCents = 1200 } = {},
) {
  const r = clampNumber(radialNorm, 0, 1, 0.5);
  const amt = clampNumber(radialAmount, 0, 1, 0.5);
  const baseCutoff = clampNumber(profile?.filter?.cutoffHz, 40, MAX_SAFE_FREQ_HZ, 2600);
  const baseSubLevel = clampNumber(profile?.subLevel, 0, 1, 0.2);
  const baseOsc2Level = clampNumber(profile?.osc2Level, 0, 1, 0.35);
  const baseOsc2Detune = clampNumber(profile?.osc2DetuneCents, -100, 100, 7);
  const baseVibratoRate = clampNumber(profile?.vibratoRateHz, 0.1, 20, 5);
  const baseVibratoDepth = clampNumber(profile?.vibratoDepthCents, 0, 100, 0);

  if (amt === 0) {
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
      vibratoRateHz: baseVibratoRate,
      vibratoDepthCents: baseVibratoDepth,
      volumeGain: 1,
    };
  }

  if (radialTarget === 'harmonics') {
    const scale = 1 + (r - 0.5) * 1.6 * amt;
    return {
      radialNorm: r,
      cutoffHz: clampNumber(baseCutoff * Math.pow(1 + 2.4 * amt, (r - 0.5) * 2), 40, MAX_SAFE_FREQ_HZ, baseCutoff),
      subLevel: clampNumber(baseSubLevel * scale, 0, 1, baseSubLevel),
      osc2Level: clampNumber(baseOsc2Level * scale, 0, 1, baseOsc2Level),
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
      vibratoRateHz: baseVibratoRate,
      vibratoDepthCents: baseVibratoDepth,
      volumeGain: 1,
    };
  }

  if (radialTarget === 'vibrato') {
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
      vibratoRateHz: baseVibratoRate,
      vibratoDepthCents: clampNumber(baseVibratoDepth + r * 60 * amt, 0, 100, baseVibratoDepth),
      volumeGain: 1,
    };
  }

  if (radialTarget === 'vibratoRate') {
    // Innen langsam (lange Vibrato-Periode), außen schnell (kurze Periode)
    const rateSpan = 1 + 3 * amt;
    const rateHz = clampNumber(baseVibratoRate * Math.pow(rateSpan, (r - 0.5) * 2), 0.3, 18, baseVibratoRate);
    const depthCents = baseVibratoDepth > 0
      ? baseVibratoDepth
      : clampNumber(Math.round(18 * amt), 0, 100, 0);
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
      vibratoRateHz: rateHz,
      vibratoDepthCents: depthCents,
      volumeGain: 1,
    };
  }

  if (radialTarget === 'volume') {
    const minGain = Math.max(0.05, 1 - 0.92 * amt);
    const maxGain = 1 + 0.35 * amt;
    const volumeGain = minGain + (maxGain - minGain) * Math.pow(r, 1.35);
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: 0,
      vibratoRateHz: baseVibratoRate,
      vibratoDepthCents: baseVibratoDepth,
      volumeGain,
    };
  }

  if (radialTarget === 'pitchArm') {
    const span = clampNumber(armPitchSpanCents, 100, 4800, 1200);
    return {
      radialNorm: r,
      cutoffHz: baseCutoff,
      subLevel: baseSubLevel,
      osc2Level: baseOsc2Level,
      osc2DetuneCents: baseOsc2Detune,
      pitchOffsetCents: (r - 0.5) * 2 * span * amt,
      vibratoRateHz: baseVibratoRate,
      vibratoDepthCents: baseVibratoDepth,
      volumeGain: 1,
    };
  }

  // Default: 'filterCutoff'
  const cutoffSpan = 1 + 6 * amt;
  return {
    radialNorm: r,
    cutoffHz: clampNumber(baseCutoff * Math.pow(cutoffSpan, (r - 0.5) * 2), 40, MAX_SAFE_FREQ_HZ, baseCutoff),
    subLevel: baseSubLevel,
    osc2Level: baseOsc2Level,
    osc2DetuneCents: baseOsc2Detune,
    pitchOffsetCents: 0,
    vibratoRateHz: baseVibratoRate,
    vibratoDepthCents: baseVibratoDepth,
    volumeGain: 1,
  };
}

export function computeRotationPadOffset(expressionPads = [], { turnsPerOctave = 1 } = {}) {
  const safeTurns = clampNumber(turnsPerOctave, 0.25, 4, 1);
  const centsPerTurn = 1200 / safeTurns;
  if (!Array.isArray(expressionPads) || expressionPads.length === 0) {
    return { transposeCents: 0, rotationDeg: 0 };
  }

  let transposeCents = 0;
  for (const pad of expressionPads) {
    if (!pad || pad.target !== 'rotation') {
      continue;
    }
    const amt = clampNumber(pad.amount, 0, 1, 0.5);
    if (amt <= 0) {
      continue;
    }
    const d = (clampNumber(pad.value, 0, 1, 0.5) - 0.5) * 2;
    transposeCents += d * centsPerTurn * amt;
  }

  const rotationDeg = transposeCents === 0 ? 0 : -(transposeCents / centsPerTurn) * 360;
  return { transposeCents, rotationDeg };
}

export function applyExpressionModulations(
  baseMod,
  expressionPads = [],
  _profile = null,
  { armPitchSpanCents = 1200 } = {},
) {
  if (!Array.isArray(expressionPads) || expressionPads.length === 0) {
    return baseMod;
  }

  const span = clampNumber(armPitchSpanCents, 100, 4800, 1200);
  let cutoffHz = baseMod.cutoffHz;
  let subLevel = baseMod.subLevel;
  let osc2Level = baseMod.osc2Level;
  const osc2DetuneCents = baseMod.osc2DetuneCents;
  let pitchOffsetCents = baseMod.pitchOffsetCents;
  let vibratoRateHz = baseMod.vibratoRateHz;
  let vibratoDepthCents = baseMod.vibratoDepthCents;
  let volumeGain = baseMod.volumeGain;

  for (const pad of expressionPads) {
    if (!pad || pad.target === 'rotation') {
      continue;
    }
    const amt = clampNumber(pad.amount, 0, 1, 0.5);
    if (amt <= 0) {
      continue;
    }
    const val = clampNumber(pad.value, 0, 1, 0.5);
    const delta = (val - 0.5) * 2; // -1 .. +1, neutral bei 0.5

    if (pad.target === 'filterCutoff') {
      cutoffHz = clampNumber(cutoffHz * Math.pow(1 + 6 * amt, delta), 40, MAX_SAFE_FREQ_HZ, cutoffHz);
    } else if (pad.target === 'harmonics') {
      const scale = 1 + delta * 0.8 * amt;
      cutoffHz = clampNumber(cutoffHz * Math.pow(1 + 2.4 * amt, delta), 40, MAX_SAFE_FREQ_HZ, cutoffHz);
      subLevel = clampNumber(subLevel * scale, 0, 1, subLevel);
      osc2Level = clampNumber(osc2Level * scale, 0, 1, osc2Level);
    } else if (pad.target === 'vibrato') {
      vibratoDepthCents = clampNumber(vibratoDepthCents + delta * 60 * amt, 0, 100, vibratoDepthCents);
    } else if (pad.target === 'vibratoRate') {
      const rateSpan = 1 + 3 * amt;
      vibratoRateHz = clampNumber(vibratoRateHz * Math.pow(rateSpan, delta), 0.3, 18, vibratoRateHz);
      if (vibratoDepthCents <= 0 && Math.abs(delta) > 0.01) {
        vibratoDepthCents = clampNumber(Math.round(18 * amt * Math.abs(delta)), 0, 100, 0);
      }
    } else if (pad.target === 'volume') {
      const factor = delta < 0
        ? 1 + delta * Math.min(0.95, 0.92 * amt)
        : 1 + delta * 0.35 * amt;
      volumeGain = clampNumber(volumeGain * factor, 0.02, 2.5, volumeGain);
    } else if (pad.target === 'pitchArm') {
      pitchOffsetCents += delta * span * amt;
    }
  }

  return {
    radialNorm: baseMod.radialNorm,
    cutoffHz,
    subLevel,
    osc2Level,
    osc2DetuneCents,
    pitchOffsetCents,
    vibratoRateHz,
    vibratoDepthCents,
    volumeGain,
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
