import { DEFAULT_A4_HZ, createCustomDivision } from './tuning.js';
import { DEFAULT_NEUTRALITY_CENTS } from './scoring.js';

export const APP_NAME = 'HelixEar';
export const SCHEMA_VERSION = 1;

const LAYOUT_MODES = new Set(['split', 'tabs', 'popout']);
const ACTIVE_TABS = new Set(['spiral', 'dsp']);
const SIDE_TABS = new Set(['dsp', 'training', 'tuning']);
const TRAINING_MODES = new Set(['free', 'absolute', 'relative', 'sequence', 'interval', 'chord']);
const RETRY_BEHAVIORS = new Set(['reveal', 'repeat', 'adaptive']);
const INTERVAL_DIRECTIONS = new Set(['both', 'up', 'down']);
const INTERVAL_PLAYBACKS = new Set(['sequential', 'simultaneous']);
const CHORD_PLAYBACKS = new Set(['simultaneous', 'arpeggio']);
const RADIAL_TARGETS = new Set(['filterCutoff', 'harmonics', 'vibrato', 'vibratoRate', 'volume', 'pitchArm']);
export const EXPRESSION_PAD_TARGETS = new Set(['rotation', 'filterCutoff', 'harmonics', 'vibrato', 'vibratoRate', 'volume', 'pitchArm']);
const RANGE_UNITS = new Set(['note', 'hz']);
const OFFSET_MODES = new Set(['interval', 'cents']);
const WAVEFORMS = new Set(['sine', 'triangle', 'sawtooth', 'square']);
const SOURCE_TYPES = new Set(['osc', 'sample']);
const SAMPLE_IDS = new Set(['piano', 'strings', 'marimba', 'nylon', 'custom']);
const FILTER_TYPES = new Set(['lowpass', 'bandpass', 'highpass']);

function clamp(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, num));
}

function pickEnum(value, allowed, fallback) {
  return allowed.has(value) ? value : fallback;
}

function createDefaultSynthProfile(overrides = {}) {
  return {
    sourceType: overrides.sourceType ?? 'osc',
    sampleId: overrides.sampleId ?? 'piano',
    waveform: overrides.waveform ?? 'triangle',
    subLevel: overrides.subLevel ?? 0.2,
    osc2Enabled: overrides.osc2Enabled ?? false,
    osc2Waveform: overrides.osc2Waveform ?? 'sine',
    osc2DetuneCents: overrides.osc2DetuneCents ?? 7,
    osc2Level: overrides.osc2Level ?? 0.35,
    adsr: {
      attackSec: overrides.adsr?.attackSec ?? 0.015,
      decaySec: overrides.adsr?.decaySec ?? 0.14,
      sustain: overrides.adsr?.sustain ?? 0.72,
      releaseSec: overrides.adsr?.releaseSec ?? 0.28,
    },
    filter: {
      type: overrides.filter?.type ?? 'lowpass',
      cutoffHz: overrides.filter?.cutoffHz ?? 2600,
      q: overrides.filter?.q ?? 1.2,
    },
    glideSec: overrides.glideSec ?? 0.03,
    vibratoRateHz: overrides.vibratoRateHz ?? 5.0,
    vibratoDepthCents: overrides.vibratoDepthCents ?? 0,
  };
}

export function createDefaultState() {
  return {
    layout: {
      mode: 'split',
      activeTab: 'spiral',
      sideTab: 'dsp',
    },
    tuning: {
      a4Hz: DEFAULT_A4_HZ,
      microOffsetCents: 0,
      divisionId: '12-tet',
      turnsPerOctave: 1,
      startAngleDeg: 0,
      extraHelices: [],
      minCents: 2400, // C2
      maxCents: 7200, // C6
      rangeUnit: 'note',
      overtoneRootCents: 2400, // C2
      overtoneMinPartial: 1,
      overtoneMaxPartial: 16,
      customDivisions: [],
    },
    input: {
      snapEnabled: true,
      looseSnap: false,
      snapRadiusCents: 35,
      overtoneBendRatioUp: 0.45,
      overtoneBendRatioDown: 0.35,
      radialTarget: 'filterCutoff',
      radialAmount: 0.5,
      expressionPads: [],
      showSpiralTrail: true,
      trailDurationMs: 1800,
      showCentOffsetOnSpiral: true,
      showPitchScope: true,
      showOscilloscope: true,
    },
    synth: {
      audio: {
        masterGain: 0.75,
        autoGainPolyphony: true,
        limiterEnabled: true,
        latencyHint: 'interactive',
      },
      separateTrainingProfiles: false,
      answerProfile: createDefaultSynthProfile(),
      promptProfile: createDefaultSynthProfile({ waveform: 'sine', subLevel: 0.12 }),
    },
    training: {
      mode: 'free',
      neutralityCents: DEFAULT_NEUTRALITY_CENTS,
      octaveEquivalent: false,
      maxRetriesPerStep: 1,
      retryExhaustedBehavior: 'reveal',
      minOctave: 3,
      maxOctave: 5,
      absoluteMinCents: null,
      absoluteMaxCents: null,
      intervalDirection: 'both',
      minIntervalCents: 100,
      maxIntervalCents: 1200,
      allowedIntervalCents: [],
      intervalPlayback: 'sequential',
      chordPlayback: 'simultaneous',
      allowedChordNames: [],
      chordAllowInversions: false,
      autoAdvanceOnHit: false,
      autoAdvanceDelayMs: 900,
      sequenceInfinite: true,
      sequenceLength: 4,
      sequenceTempoBpm: 110,
      sequenceBasePenalty: 0.2,
    },
    results: [],
  };
}

function normalizeSynthProfile(raw, fallback) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const adsr = src.adsr && typeof src.adsr === 'object' ? src.adsr : {};
  const filter = src.filter && typeof src.filter === 'object' ? src.filter : {};

  return {
    sourceType: pickEnum(src.sourceType, SOURCE_TYPES, fallback.sourceType),
    sampleId: pickEnum(src.sampleId, SAMPLE_IDS, fallback.sampleId),
    waveform: pickEnum(src.waveform, WAVEFORMS, fallback.waveform),
    subLevel: clamp(src.subLevel, 0, 1, fallback.subLevel),
    osc2Enabled: typeof src.osc2Enabled === 'boolean' ? src.osc2Enabled : fallback.osc2Enabled,
    osc2Waveform: pickEnum(src.osc2Waveform, WAVEFORMS, fallback.osc2Waveform),
    osc2DetuneCents: clamp(src.osc2DetuneCents, -100, 100, fallback.osc2DetuneCents),
    osc2Level: clamp(src.osc2Level, 0, 1, fallback.osc2Level),
    adsr: {
      attackSec: clamp(adsr.attackSec, 0.001, 5, fallback.adsr.attackSec),
      decaySec: clamp(adsr.decaySec, 0.005, 5, fallback.adsr.decaySec),
      sustain: clamp(adsr.sustain, 0, 1, fallback.adsr.sustain),
      releaseSec: clamp(adsr.releaseSec, 0.005, 10, fallback.adsr.releaseSec),
    },
    filter: {
      type: pickEnum(filter.type, FILTER_TYPES, fallback.filter.type),
      cutoffHz: clamp(filter.cutoffHz, 40, 20000, fallback.filter.cutoffHz),
      q: clamp(filter.q, 0.1, 30, fallback.filter.q),
    },
    glideSec: clamp(src.glideSec, 0, 2, fallback.glideSec),
    vibratoRateHz: clamp(src.vibratoRateHz, 0.1, 20, fallback.vibratoRateHz),
    vibratoDepthCents: clamp(src.vibratoDepthCents, 0, 100, fallback.vibratoDepthCents),
  };
}

function normalizeCustomDivisions(rawDivisions) {
  if (!Array.isArray(rawDivisions)) {
    return [];
  }

  const normalized = [];
  for (const item of rawDivisions) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    try {
      const div = createCustomDivision(item);
      normalized.push({
        id: div.id,
        name: div.name,
        cents: [...div.cents],
        labels: [...div.labels],
      });
    } catch {
      // Ungültige Einträge werden beim Migrieren übersprungen
    }
  }
  return normalized;
}

export function migrateState(raw) {
  if (!raw || typeof raw !== 'object') {
    return createDefaultState();
  }

  if (raw.schemaVersion !== undefined) {
    const version = Number(raw.schemaVersion);
    if (!Number.isInteger(version) || version < 1) {
      throw new RangeError(`Ungültige schemaVersion: ${raw.schemaVersion}`);
    }
    if (version > SCHEMA_VERSION) {
      throw new Error(`Nicht unterstützte schemaVersion ${version} (maximal unterstützt: ${SCHEMA_VERSION}).`);
    }
  }

  const defaults = createDefaultState();
  const layout = raw.layout && typeof raw.layout === 'object' ? raw.layout : {};
  const tuning = raw.tuning && typeof raw.tuning === 'object' ? raw.tuning : {};
  const input = raw.input && typeof raw.input === 'object' ? raw.input : {};
  const synth = raw.synth && typeof raw.synth === 'object' ? raw.synth : {};
  const audio = synth.audio && typeof synth.audio === 'object' ? synth.audio : {};
  const training = raw.training && typeof raw.training === 'object' ? raw.training : {};

  const minOctave = Math.round(clamp(training.minOctave, 1, 7, defaults.training.minOctave));
  const maxOctave = Math.round(clamp(training.maxOctave, minOctave, 7, Math.max(minOctave, defaults.training.maxOctave)));

  const parseOptionalCents = (val) => {
    if (val === null || val === undefined || val === '') {
      return null;
    }
    const num = Number(val);
    return Number.isFinite(num) ? Math.min(9600, Math.max(1200, num)) : null;
  };
  const absoluteMinCents = parseOptionalCents(training.absoluteMinCents);
  const rawAbsoluteMaxCents = parseOptionalCents(training.absoluteMaxCents);
  const absoluteMaxCents = (absoluteMinCents !== null && rawAbsoluteMaxCents !== null)
    ? Math.max(absoluteMinCents, rawAbsoluteMaxCents)
    : rawAbsoluteMaxCents;

  const minIntervalCents = Math.round(clamp(training.minIntervalCents, 0, 2400, defaults.training.minIntervalCents));
  const maxIntervalCents = Math.round(clamp(training.maxIntervalCents, minIntervalCents, 3600, Math.max(minIntervalCents, defaults.training.maxIntervalCents)));
  const allowedIntervalCents = Array.isArray(training.allowedIntervalCents)
    ? [...new Set(
      training.allowedIntervalCents
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v >= 0 && v <= 3600)
        .map((v) => Math.round(v)),
    )].sort((a, b) => a - b)
    : [];

  const allowedChordNames = Array.isArray(training.allowedChordNames)
    ? [...new Set(
      training.allowedChordNames
        .map((v) => String(v ?? '').trim())
        .filter(Boolean),
    )]
    : [];

  const latencyChoices = new Set(['interactive', 'balanced', 'playback']);

  const minCents = clamp(tuning.minCents, 1200, 8400, defaults.tuning.minCents);
  const maxCents = clamp(tuning.maxCents, minCents + 600, 9600, Math.max(minCents + 600, defaults.tuning.maxCents));
  const normalizeAngleDeg = (value, fallback = 0) => {
    const num = Number(value);
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return ((num % 360) + 360) % 360;
  };
  const startAngleDeg = normalizeAngleDeg(tuning.startAngleDeg, defaults.tuning.startAngleDeg);
  const extraHelices = Array.isArray(tuning.extraHelices)
    ? tuning.extraHelices.slice(0, 5).map((item, idx) => {
      const src = item && typeof item === 'object' ? item : {};
      const hasCustom = src.customAngleDeg !== null && src.customAngleDeg !== undefined && src.customAngleDeg !== '';
      const customNum = hasCustom ? Number(src.customAngleDeg) : Number.NaN;
      return {
        id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `h${idx + 1}`,
        offsetMode: pickEnum(src.offsetMode, OFFSET_MODES, 'interval'),
        offsetCents: Math.round(clamp(src.offsetCents, -2400, 2400, 700)),
        customAngleDeg: Number.isFinite(customNum) ? normalizeAngleDeg(customNum, 0) : null,
      };
    })
    : [];
  const overtoneMinPartial = Math.round(clamp(tuning.overtoneMinPartial, 1, 1024, defaults.tuning.overtoneMinPartial));
  const rawOvertoneMax = tuning.overtoneMaxPartial !== undefined
    ? tuning.overtoneMaxPartial
    : (tuning.overtoneCount !== undefined ? overtoneMinPartial + Number(tuning.overtoneCount) - 1 : defaults.tuning.overtoneMaxPartial);
  const overtoneMaxPartial = Math.round(clamp(rawOvertoneMax, overtoneMinPartial + 1, 2048, Math.max(overtoneMinPartial + 1, defaults.tuning.overtoneMaxPartial)));

  const expressionPads = Array.isArray(input.expressionPads)
    ? input.expressionPads.slice(0, 4).map((item, idx) => {
      const src = item && typeof item === 'object' ? item : {};
      return {
        id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : `pad-${idx + 1}`,
        target: pickEnum(src.target, EXPRESSION_PAD_TARGETS, idx === 0 ? 'rotation' : 'filterCutoff'),
        value: clamp(src.value, 0, 1, 0.5),
        amount: clamp(src.amount, 0, 1, 0.5),
        springReturn: Boolean(src.springReturn),
      };
    })
    : [];

  return {
    layout: {
      mode: pickEnum(layout.mode, LAYOUT_MODES, defaults.layout.mode),
      activeTab: pickEnum(layout.activeTab, ACTIVE_TABS, defaults.layout.activeTab),
      sideTab: pickEnum(layout.sideTab, SIDE_TABS, defaults.layout.sideTab),
    },
    tuning: {
      a4Hz: clamp(tuning.a4Hz, 380, 500, defaults.tuning.a4Hz),
      microOffsetCents: clamp(tuning.microOffsetCents, -100, 100, defaults.tuning.microOffsetCents),
      divisionId: typeof tuning.divisionId === 'string' && tuning.divisionId.trim()
        ? tuning.divisionId.trim()
        : defaults.tuning.divisionId,
      turnsPerOctave: clamp(tuning.turnsPerOctave, 0.25, 4, defaults.tuning.turnsPerOctave),
      startAngleDeg,
      extraHelices,
      minCents,
      maxCents,
      rangeUnit: pickEnum(tuning.rangeUnit, RANGE_UNITS, defaults.tuning.rangeUnit),
      overtoneRootCents: clamp(tuning.overtoneRootCents, 1200, 7200, defaults.tuning.overtoneRootCents),
      overtoneMinPartial,
      overtoneMaxPartial,
      customDivisions: normalizeCustomDivisions(tuning.customDivisions),
    },
    input: {
      snapEnabled: typeof input.snapEnabled === 'boolean' ? input.snapEnabled : defaults.input.snapEnabled,
      looseSnap: typeof input.looseSnap === 'boolean' ? input.looseSnap : defaults.input.looseSnap,
      snapRadiusCents: clamp(input.snapRadiusCents, 0, 200, defaults.input.snapRadiusCents),
      overtoneBendRatioUp: clamp(input.overtoneBendRatioUp, 0, 0.95, defaults.input.overtoneBendRatioUp),
      overtoneBendRatioDown: clamp(input.overtoneBendRatioDown, 0, 0.95, defaults.input.overtoneBendRatioDown),
      radialTarget: pickEnum(input.radialTarget, RADIAL_TARGETS, defaults.input.radialTarget),
      radialAmount: clamp(input.radialAmount, 0, 1, defaults.input.radialAmount),
      expressionPads,
      showSpiralTrail: typeof input.showSpiralTrail === 'boolean' ? input.showSpiralTrail : defaults.input.showSpiralTrail,
      trailDurationMs: Math.round(clamp(input.trailDurationMs, 0, 10000, defaults.input.trailDurationMs)),
      showCentOffsetOnSpiral: typeof input.showCentOffsetOnSpiral === 'boolean'
        ? input.showCentOffsetOnSpiral
        : defaults.input.showCentOffsetOnSpiral,
      showPitchScope: typeof input.showPitchScope === 'boolean'
        ? input.showPitchScope
        : defaults.input.showPitchScope,
      showOscilloscope: typeof input.showOscilloscope === 'boolean'
        ? input.showOscilloscope
        : defaults.input.showOscilloscope,
    },
    synth: {
      audio: {
        masterGain: clamp(audio.masterGain, 0, 1, defaults.synth.audio.masterGain),
        autoGainPolyphony: typeof audio.autoGainPolyphony === 'boolean'
          ? audio.autoGainPolyphony
          : defaults.synth.audio.autoGainPolyphony,
        limiterEnabled: typeof audio.limiterEnabled === 'boolean'
          ? audio.limiterEnabled
          : defaults.synth.audio.limiterEnabled,
        latencyHint: pickEnum(audio.latencyHint, latencyChoices, defaults.synth.audio.latencyHint),
      },
      separateTrainingProfiles: typeof synth.separateTrainingProfiles === 'boolean'
        ? synth.separateTrainingProfiles
        : defaults.synth.separateTrainingProfiles,
      answerProfile: normalizeSynthProfile(synth.answerProfile, defaults.synth.answerProfile),
      promptProfile: normalizeSynthProfile(synth.promptProfile, defaults.synth.promptProfile),
    },
    training: {
      mode: pickEnum(training.mode, TRAINING_MODES, defaults.training.mode),
      neutralityCents: clamp(training.neutralityCents, 5, 600, defaults.training.neutralityCents),
      octaveEquivalent: typeof training.octaveEquivalent === 'boolean'
        ? training.octaveEquivalent
        : defaults.training.octaveEquivalent,
      maxRetriesPerStep: Math.round(clamp(training.maxRetriesPerStep, 0, 10, defaults.training.maxRetriesPerStep)),
      retryExhaustedBehavior: pickEnum(
        training.retryExhaustedBehavior,
        RETRY_BEHAVIORS,
        defaults.training.retryExhaustedBehavior,
      ),
      minOctave,
      maxOctave,
      absoluteMinCents,
      absoluteMaxCents,
      intervalDirection: pickEnum(training.intervalDirection, INTERVAL_DIRECTIONS, defaults.training.intervalDirection),
      minIntervalCents,
      maxIntervalCents,
      allowedIntervalCents,
      intervalPlayback: pickEnum(training.intervalPlayback, INTERVAL_PLAYBACKS, defaults.training.intervalPlayback),
      chordPlayback: pickEnum(training.chordPlayback, CHORD_PLAYBACKS, defaults.training.chordPlayback),
      allowedChordNames,
      chordAllowInversions: typeof training.chordAllowInversions === 'boolean'
        ? training.chordAllowInversions
        : defaults.training.chordAllowInversions,
      autoAdvanceOnHit: typeof training.autoAdvanceOnHit === 'boolean'
        ? training.autoAdvanceOnHit
        : defaults.training.autoAdvanceOnHit,
      autoAdvanceDelayMs: Math.round(clamp(training.autoAdvanceDelayMs, 250, 3000, defaults.training.autoAdvanceDelayMs)),
      sequenceInfinite: typeof training.sequenceInfinite === 'boolean'
        ? training.sequenceInfinite
        : defaults.training.sequenceInfinite,
      sequenceLength: Math.round(clamp(training.sequenceLength, 2, 8, defaults.training.sequenceLength)),
      sequenceTempoBpm: Math.round(clamp(training.sequenceTempoBpm, 40, 240, defaults.training.sequenceTempoBpm)),
      sequenceBasePenalty: clamp(training.sequenceBasePenalty, 0, 1, defaults.training.sequenceBasePenalty),
    },
    results: Array.isArray(raw.results) ? raw.results.slice(0, 1000) : [],
  };
}

export function serializeExportEnvelope(state) {
  const envelope = {
    app: APP_NAME,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: migrateState(state),
  };
  return JSON.stringify(envelope, null, 2);
}

export function parseImportEnvelope(jsonString) {
  if (typeof jsonString !== 'string' || jsonString.trim() === '') {
    throw new SyntaxError('Export-JSON ist leer.');
  }

  const parsed = JSON.parse(jsonString);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new TypeError('Export-JSON muss ein Objekt sein.');
  }

  if (parsed.app !== APP_NAME) {
    throw new Error(`Ungültiger App-Bezeichner im Import (erwartet "${APP_NAME}").`);
  }

  const version = Number(parsed.schemaVersion);
  if (!Number.isInteger(version) || version < 1) {
    throw new RangeError(`Ungültige schemaVersion im Import: ${parsed.schemaVersion}`);
  }
  if (version > SCHEMA_VERSION) {
    throw new Error(`Importierte schemaVersion ${version} ist neuer als unterstützt (${SCHEMA_VERSION}).`);
  }

  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new TypeError('Import-Envelope enthält kein gültiges "data"-Objekt.');
  }

  return {
    schemaVersion: version,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    state: migrateState({ ...parsed.data, schemaVersion: version }),
  };
}
