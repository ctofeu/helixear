export const SOUND_PRESETS = Object.freeze([
  Object.freeze({
    id: 'warm-triangle',
    name: 'Standard (Warm Triangle)',
    profile: Object.freeze({
      waveform: 'triangle',
      subLevel: 0.2,
      osc2Enabled: false,
      osc2Waveform: 'sine',
      osc2DetuneCents: 7,
      osc2Level: 0.35,
      adsr: Object.freeze({ attackSec: 0.015, decaySec: 0.14, sustain: 0.72, releaseSec: 0.28 }),
      filter: Object.freeze({ type: 'lowpass', cutoffHz: 2600, q: 1.2 }),
      glideSec: 0.03,
      vibratoRateHz: 5.0,
      vibratoDepthCents: 0,
    }),
  }),
  Object.freeze({
    id: 'pure-sine',
    name: 'Sinus Pur (Referenz)',
    profile: Object.freeze({
      waveform: 'sine',
      subLevel: 0,
      osc2Enabled: false,
      osc2Waveform: 'sine',
      osc2DetuneCents: 0,
      osc2Level: 0,
      adsr: Object.freeze({ attackSec: 0.012, decaySec: 0.08, sustain: 0.88, releaseSec: 0.18 }),
      filter: Object.freeze({ type: 'lowpass', cutoffHz: 12000, q: 0.7 }),
      glideSec: 0.015,
      vibratoRateHz: 5.0,
      vibratoDepthCents: 0,
    }),
  }),
  Object.freeze({
    id: 'warm-pad',
    name: 'Warm Pad',
    profile: Object.freeze({
      waveform: 'sawtooth',
      subLevel: 0.28,
      osc2Enabled: true,
      osc2Waveform: 'triangle',
      osc2DetuneCents: 9,
      osc2Level: 0.45,
      adsr: Object.freeze({ attackSec: 0.24, decaySec: 0.35, sustain: 0.82, releaseSec: 0.85 }),
      filter: Object.freeze({ type: 'lowpass', cutoffHz: 1150, q: 1.8 }),
      glideSec: 0.07,
      vibratoRateHz: 4.5,
      vibratoDepthCents: 6,
    }),
  }),
  Object.freeze({
    id: 'pluck-harp',
    name: 'Pluck / Harfe',
    profile: Object.freeze({
      waveform: 'triangle',
      subLevel: 0.08,
      osc2Enabled: true,
      osc2Waveform: 'sawtooth',
      osc2DetuneCents: -4,
      osc2Level: 0.22,
      adsr: Object.freeze({ attackSec: 0.004, decaySec: 0.22, sustain: 0.18, releaseSec: 0.45 }),
      filter: Object.freeze({ type: 'lowpass', cutoffHz: 3200, q: 1.5 }),
      glideSec: 0.0,
      vibratoRateHz: 5.5,
      vibratoDepthCents: 0,
    }),
  }),
  Object.freeze({
    id: 'organ',
    name: 'Orgel',
    profile: Object.freeze({
      waveform: 'square',
      subLevel: 0.35,
      osc2Enabled: true,
      osc2Waveform: 'triangle',
      osc2DetuneCents: 2,
      osc2Level: 0.3,
      adsr: Object.freeze({ attackSec: 0.008, decaySec: 0.05, sustain: 0.95, releaseSec: 0.09 }),
      filter: Object.freeze({ type: 'lowpass', cutoffHz: 1900, q: 0.9 }),
      glideSec: 0.0,
      vibratoRateHz: 6.2,
      vibratoDepthCents: 5,
    }),
  }),
  Object.freeze({
    id: 'overtone-flute',
    name: 'Oberton-Flöte',
    profile: Object.freeze({
      waveform: 'sine',
      subLevel: 0.05,
      osc2Enabled: true,
      osc2Waveform: 'triangle',
      osc2DetuneCents: 3,
      osc2Level: 0.28,
      adsr: Object.freeze({ attackSec: 0.065, decaySec: 0.12, sustain: 0.85, releaseSec: 0.32 }),
      filter: Object.freeze({ type: 'bandpass', cutoffHz: 1650, q: 1.4 }),
      glideSec: 0.04,
      vibratoRateHz: 5.4,
      vibratoDepthCents: 10,
    }),
  }),
]);

export function applySoundPreset(targetProfile, presetId) {
  if (!targetProfile || typeof targetProfile !== 'object') {
    return false;
  }
  const preset = SOUND_PRESETS.find((item) => item.id === presetId);
  if (!preset) {
    return false;
  }

  const p = preset.profile;
  targetProfile.waveform = p.waveform;
  targetProfile.subLevel = p.subLevel;
  targetProfile.osc2Enabled = p.osc2Enabled;
  targetProfile.osc2Waveform = p.osc2Waveform;
  targetProfile.osc2DetuneCents = p.osc2DetuneCents;
  targetProfile.osc2Level = p.osc2Level;
  targetProfile.adsr = {
    attackSec: p.adsr.attackSec,
    decaySec: p.adsr.decaySec,
    sustain: p.adsr.sustain,
    releaseSec: p.adsr.releaseSec,
  };
  targetProfile.filter = {
    type: p.filter.type,
    cutoffHz: p.filter.cutoffHz,
    q: p.filter.q,
  };
  targetProfile.glideSec = p.glideSec;
  targetProfile.vibratoRateHz = p.vibratoRateHz;
  targetProfile.vibratoDepthCents = p.vibratoDepthCents;
  return true;
}
