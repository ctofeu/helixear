import { A4_ABS_CENTS, PRESET_DIVISIONS, findNearestNode } from '../core/tuning.js';

export const MIN_CUTOFF_HZ = 40;
export const MAX_CUTOFF_HZ = 20000;

function clamp(value, min, max, fallback = min) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

export function cutoffSliderToHz(norm) {
  const t = clamp(norm, 0, 1, 0.5);
  return MIN_CUTOFF_HZ * Math.pow(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ, t);
}

export function hzToCutoffSlider(hz) {
  const safeHz = clamp(hz, MIN_CUTOFF_HZ, MAX_CUTOFF_HZ, 2600);
  return Math.log(safeHz / MIN_CUTOFF_HZ) / Math.log(MAX_CUTOFF_HZ / MIN_CUTOFF_HZ);
}

export class PitchHistoryBuffer {
  constructor({ windowMs = 4000, maxSamples = 600 } = {}) {
    this.windowMs = Math.max(250, Number(windowMs) || 4000);
    this.maxSamples = Math.max(1, Number(maxSamples) || 600);
    this.samples = [];
  }

  pushSample(timeMs, voices) {
    const safeTime = Number(timeMs);
    if (!Number.isFinite(safeTime)) {
      return;
    }

    const copiedVoices = Array.isArray(voices)
      ? voices.map((v) => ({
        id: v.id,
        role: v.role ?? 'answer',
        realCents: v.realCents,
        realHz: v.realHz,
        targetCents: v.targetCents,
      }))
      : [];

    this.samples.push({ timeMs: safeTime, voices: copiedVoices });
    this._prune(safeTime);
  }

  _prune(nowMs) {
    const cutoffTime = nowMs - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].timeMs < cutoffTime) {
      this.samples.shift();
    }
    if (this.samples.length > this.maxSamples) {
      this.samples.splice(0, this.samples.length - this.maxSamples);
    }
  }

  getSamples(nowMs) {
    if (Number.isFinite(nowMs)) {
      this._prune(nowMs);
    }
    return this.samples;
  }

  clear() {
    this.samples = [];
  }
}

export function computeScopeViewport({
  samples,
  referenceCents = null,
  minSpanCents = 240,
  paddingCents = 40,
}) {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;

  if (Array.isArray(samples)) {
    for (const sample of samples) {
      for (const voice of sample.voices) {
        if (!Number.isFinite(voice.realCents)) {
          continue;
        }
        if (voice.realCents < lo) {
          lo = voice.realCents;
        }
        if (voice.realCents > hi) {
          hi = voice.realCents;
        }
      }
    }
  }

  if (Number.isFinite(referenceCents)) {
    if (referenceCents < lo) {
      lo = referenceCents;
    }
    if (referenceCents > hi) {
      hi = referenceCents;
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    const center = Number.isFinite(referenceCents) ? referenceCents : A4_ABS_CENTS;
    const half = minSpanCents / 2;
    return { minCents: center - half, maxCents: center + half, spanCents: minSpanCents };
  }

  lo -= paddingCents;
  hi += paddingCents;

  const span = hi - lo;
  if (span < minSpanCents) {
    const center = (lo + hi) / 2;
    const half = minSpanCents / 2;
    lo = center - half;
    hi = center + half;
  }

  return { minCents: lo, maxCents: hi, spanCents: hi - lo };
}

export function mapSampleToScopeCoords({
  timeMs,
  cents,
  nowMs,
  windowMs,
  width,
  height,
  minCents,
  maxCents,
  padding = { top: 14, right: 14, bottom: 20, left: 52 },
}) {
  const plotW = Math.max(1, width - padding.left - padding.right);
  const plotH = Math.max(1, height - padding.top - padding.bottom);
  const ageNorm = clamp((nowMs - timeMs) / Math.max(1, windowMs), 0, 1, 0);
  const x = padding.left + (1 - ageNorm) * plotW;

  const span = Math.max(1, maxCents - minCents);
  const yNorm = (cents - minCents) / span;
  const y = height - padding.bottom - yNorm * plotH;

  return { x, y };
}

export function computeLiveDeviation({
  activeVoice,
  explicitReferenceCents = null,
  division = PRESET_DIVISIONS['12-tet'],
}) {
  if (!activeVoice || !Number.isFinite(activeVoice.realCents)) {
    return null;
  }

  let refCents;
  let refLabel;

  if (Number.isFinite(explicitReferenceCents)) {
    refCents = explicitReferenceCents;
    const node = findNearestNode(explicitReferenceCents, division);
    refLabel = `${node.label}${node.octave}`;
  } else {
    const node = findNearestNode(activeVoice.realCents, division);
    refCents = node.nodeCents;
    refLabel = `${node.label}${node.octave}`;
  }

  return {
    refCents,
    refLabel,
    deviationCents: activeVoice.realCents - refCents,
    realHz: activeVoice.realHz,
    realCents: activeVoice.realCents,
  };
}
