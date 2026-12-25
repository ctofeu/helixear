export const TRAINING_PRESETS = Object.freeze([
  Object.freeze({
    id: 'beginner-intervals',
    name: 'Einsteiger Intervalle',
    tuning: Object.freeze({
      divisionId: '12-tet',
      minCents: 3600,
      maxCents: 6000,
    }),
    training: Object.freeze({
      mode: 'interval',
      intervalPlayback: 'sequential',
      intervalDirection: 'up',
      minIntervalCents: 200,
      maxIntervalCents: 1200,
      allowedIntervalCents: Object.freeze([200, 400, 500, 700, 1200]),
      neutralityCents: 100,
      autoAdvanceOnHit: true,
      autoAdvanceDelayMs: 900,
    }),
  }),
  Object.freeze({
    id: 'endless-melody',
    name: 'Endlos-Sequenz (Relativ)',
    tuning: Object.freeze({
      divisionId: '12-tet',
      minCents: 3600,
      maxCents: 6000,
    }),
    training: Object.freeze({
      mode: 'sequence',
      sequenceInfinite: true,
      sequenceTempoBpm: 110,
      sequenceBasePenalty: 0.2,
      intervalDirection: 'both',
      minIntervalCents: 100,
      maxIntervalCents: 700,
      allowedIntervalCents: Object.freeze([]),
    }),
  }),
  Object.freeze({
    id: 'jazz-chords',
    name: 'Jazz-Akkorde (7er & Umkehrungen)',
    tuning: Object.freeze({
      divisionId: '12-tet',
      minCents: 3600,
      maxCents: 7200,
    }),
    training: Object.freeze({
      mode: 'chord',
      chordPlayback: 'simultaneous',
      allowedChordNames: Object.freeze([
        'Maj7-Akkord',
        'Min7-Akkord',
        'Dom7-Akkord',
        'Verminderter Dreiklang',
      ]),
      chordAllowInversions: true,
    }),
  }),
  Object.freeze({
    id: 'microtonal-19tet',
    name: '19-TET Mikrotonalität',
    tuning: Object.freeze({
      divisionId: '19-tet',
      minCents: 3600,
      maxCents: 6000,
    }),
    training: Object.freeze({
      mode: 'relative',
      intervalDirection: 'both',
      minIntervalCents: 60,
      maxIntervalCents: 800,
      allowedIntervalCents: Object.freeze([]),
      neutralityCents: 60,
    }),
  }),
  Object.freeze({
    id: 'overtone-ear',
    name: 'Naturtöne (Obertöne 1–12)',
    tuning: Object.freeze({
      divisionId: 'overtones',
      overtoneRootCents: 2400,
      overtoneMinPartial: 1,
      overtoneMaxPartial: 12,
      minCents: 2400,
      maxCents: 6702,
    }),
    training: Object.freeze({
      mode: 'interval',
      intervalPlayback: 'sequential',
      intervalDirection: 'both',
      allowedIntervalCents: Object.freeze([]),
      neutralityCents: 80,
    }),
  }),
]);

export function applyTrainingPreset(state, presetId) {
  if (!state || typeof state !== 'object') {
    return { applied: false, preset: null };
  }
  const preset = TRAINING_PRESETS.find((item) => item.id === presetId);
  if (!preset) {
    return { applied: false, preset: null };
  }

  if (preset.tuning && state.tuning) {
    Object.assign(state.tuning, structuredClone(preset.tuning));
  }
  if (preset.training && state.training) {
    Object.assign(state.training, structuredClone(preset.training));
  }

  return { applied: true, preset };
}
