import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_NAME,
  SCHEMA_VERSION,
  createDefaultState,
  migrateState,
  parseImportEnvelope,
  serializeExportEnvelope,
} from '../public/src/core/state.js';

test('createDefaultState liefert gültige V1-Defaults gemäß SPECS.md', () => {
  const state = createDefaultState();
  assert.equal(state.layout.mode, 'split');
  assert.equal(state.layout.sideTab, 'dsp');
  assert.equal(state.tuning.a4Hz, 440);
  assert.equal(state.tuning.divisionId, '12-tet');
  assert.equal(state.tuning.turnsPerOctave, 1);
  assert.equal(state.tuning.startAngleDeg, 0);
  assert.deepEqual(state.tuning.extraHelices, []);
  assert.equal(state.training.neutralityCents, 100);
  assert.equal(state.training.maxRetriesPerStep, 1);
  assert.equal(state.training.retryExhaustedBehavior, 'reveal');
  assert.equal(state.training.sequenceInfinite, true);
  assert.equal(state.training.sequenceTempoBpm, 110);
  assert.equal(state.training.sequenceBasePenalty, 0.2);
  assert.equal(state.training.intervalPlayback, 'sequential');
  assert.equal(state.training.chordPlayback, 'simultaneous');
  assert.deepEqual(state.training.allowedChordNames, []);
  assert.equal(state.training.chordAllowInversions, false);
  assert.equal(state.training.autoAdvanceOnHit, false);
  assert.equal(state.training.autoAdvanceDelayMs, 900);
  assert.equal(state.training.intervalDirection, 'both');
  assert.equal(state.training.minIntervalCents, 100);
  assert.equal(state.training.maxIntervalCents, 1200);
  assert.deepEqual(state.training.allowedIntervalCents, []);
  assert.equal(state.training.absoluteMinCents, null);
  assert.equal(state.training.absoluteMaxCents, null);
  assert.equal(state.synth.separateTrainingProfiles, false);
  assert.equal(state.input.showPitchScope, true);
  assert.equal(state.input.showOscilloscope, true);
  assert.deepEqual(state.input.expressionPads, []);
  assert.equal(state.synth.audio.autoGainPolyphony, true);
  assert.equal(state.synth.audio.limiterEnabled, true);
});

test('migrateState klemmt Grenzwerte und bereinigt ungültige Enums', () => {
  const migrated = migrateState({
    schemaVersion: 1,
    layout: { mode: 'invalid', activeTab: 'nope' },
    tuning: {
      a4Hz: 999,
      microOffsetCents: -500,
      turnsPerOctave: 10,
      customDivisions: [
        { id: 'ok', name: 'OK', cents: [500, 0], labels: ['Q', 'G'] },
        { id: 'bad', name: 'Bad', cents: [1500] },
      ],
    },
    input: {
      snapRadiusCents: 999,
      radialTarget: 'unknown',
      trailDurationMs: -10,
    },
    synth: {
      answerProfile: {
        waveform: 'noise',
        filter: { type: 'notch', cutoffHz: 99999, q: -1 },
      },
    },
    training: {
      mode: 'unknown',
      neutralityCents: 0,
      maxRetriesPerStep: 50,
      retryExhaustedBehavior: 'magic',
      minOctave: 6,
      maxOctave: 2,
    },
  });

  assert.equal(migrated.layout.mode, 'split');
  assert.equal(migrated.layout.activeTab, 'spiral');
  assert.equal(migrated.tuning.a4Hz, 500);
  assert.equal(migrated.tuning.microOffsetCents, -100);
  assert.equal(migrated.tuning.turnsPerOctave, 4);
  assert.equal(migrated.tuning.customDivisions.length, 1);
  assert.deepEqual(migrated.tuning.customDivisions[0].cents, [0, 500]);
  assert.equal(migrated.input.snapRadiusCents, 200);
  assert.equal(migrated.input.radialTarget, 'filterCutoff');
  assert.equal(migrated.input.trailDurationMs, 0);
  assert.equal(migrated.synth.answerProfile.waveform, 'triangle');
  assert.equal(migrated.synth.answerProfile.filter.type, 'lowpass');
  assert.equal(migrated.synth.answerProfile.filter.cutoffHz, 20000);
  assert.equal(migrated.synth.answerProfile.filter.q, 0.1);
  assert.equal(migrated.training.mode, 'free');
  assert.equal(migrated.training.neutralityCents, 5);
  assert.equal(migrated.training.maxRetriesPerStep, 10);
  assert.equal(migrated.training.retryExhaustedBehavior, 'reveal');
  assert.equal(migrated.training.minOctave, 6);
  assert.equal(migrated.training.maxOctave, 6);

  // Migration alter Felder: detune -> filterCutoff, overtoneCount -> overtoneMaxPartial
  const legacy = migrateState({
    tuning: { overtoneMinPartial: 1, overtoneCount: 24 },
    input: { radialTarget: 'detune', looseSnap: true, overtoneBendRatioUp: 0.6, overtoneBendRatioDown: 0.2 },
  });
  assert.equal(legacy.tuning.overtoneMaxPartial, 24);
  assert.equal(legacy.input.radialTarget, 'filterCutoff');
  assert.equal(legacy.input.looseSnap, true);
  assert.equal(legacy.input.overtoneBendRatioUp, 0.6);
  assert.equal(legacy.input.overtoneBendRatioDown, 0.2);

  assert.equal(migrateState({ input: { radialTarget: 'vibratoRate' } }).input.radialTarget, 'vibratoRate');
  assert.equal(migrateState({ input: { radialTarget: 'volume' } }).input.radialTarget, 'volume');
  assert.equal(migrateState({ input: { radialTarget: 'pitchArm' } }).input.radialTarget, 'pitchArm');
  assert.equal(migrateState({ input: { showPitchScope: false } }).input.showPitchScope, false);
  assert.equal(migrateState({ input: { showOscilloscope: false } }).input.showOscilloscope, false);

  const padsMigrated = migrateState({
    input: {
      expressionPads: [
        { id: 'p1', target: 'rotation', value: 1.5, amount: -1, springReturn: true },
        { id: 'p2', target: 'invalid', value: 'bad', amount: 0.8 },
        { id: 'p3', target: 'volume', value: 0.2, amount: 0.6 },
        { id: 'p4', target: 'pitchArm', value: 0.7, amount: 2 },
        { id: 'p5', target: 'vibrato', value: 0.9, amount: 0.4 },
      ],
    },
  });
  assert.equal(padsMigrated.input.expressionPads.length, 4);
  assert.deepEqual(padsMigrated.input.expressionPads[0], {
    id: 'p1',
    target: 'rotation',
    value: 1,
    amount: 0,
    springReturn: true,
  });
  assert.deepEqual(padsMigrated.input.expressionPads[1], {
    id: 'p2',
    target: 'filterCutoff',
    value: 0.5,
    amount: 0.8,
    springReturn: false,
  });
  assert.equal(padsMigrated.input.expressionPads[3].amount, 1);

  const helixMigrated = migrateState({
    tuning: {
      startAngleDeg: -45,
      extraHelices: [
        { id: 'h1', offsetMode: 'cents', offsetCents: 350, customAngleDeg: 405 },
        { id: 'h2', offsetMode: 'invalid', offsetCents: 9999, customAngleDeg: null },
      ],
    },
  });
  assert.equal(helixMigrated.tuning.startAngleDeg, 315);
  assert.equal(helixMigrated.tuning.extraHelices.length, 2);
  assert.deepEqual(helixMigrated.tuning.extraHelices[0], {
    id: 'h1',
    offsetMode: 'cents',
    offsetCents: 350,
    customAngleDeg: 45,
  });
  assert.deepEqual(helixMigrated.tuning.extraHelices[1], {
    id: 'h2',
    offsetMode: 'interval',
    offsetCents: 2400,
    customAngleDeg: null,
  });

  // Migration und Clamping neuer Trainings-Parameter
  const trainingMigrated = migrateState({
    layout: { sideTab: 'unknown' },
    training: {
      absoluteMinCents: 6000,
      absoluteMaxCents: 4800,
      intervalDirection: 'sideways',
      minIntervalCents: 900,
      maxIntervalCents: 300,
      allowedIntervalCents: [700, 300, 300, -50, 9999, 'bad'],
      intervalPlayback: 'random',
      chordPlayback: 'broken',
      allowedChordNames: ['Dur-Dreiklang', 'Dur-Dreiklang', '  ', 'Moll-Dreiklang'],
      chordAllowInversions: true,
      autoAdvanceOnHit: true,
      autoAdvanceDelayMs: 9999,
      sequenceInfinite: false,
      sequenceLength: 99,
      sequenceTempoBpm: 999,
      sequenceBasePenalty: 5,
    },
  });
  assert.equal(trainingMigrated.layout.sideTab, 'dsp');
  assert.equal(trainingMigrated.training.absoluteMinCents, 6000);
  assert.equal(trainingMigrated.training.absoluteMaxCents, 6000);
  assert.equal(trainingMigrated.training.intervalDirection, 'both');
  assert.equal(trainingMigrated.training.minIntervalCents, 900);
  assert.equal(trainingMigrated.training.maxIntervalCents, 900);
  assert.deepEqual(trainingMigrated.training.allowedIntervalCents, [300, 700]);
  assert.equal(trainingMigrated.training.intervalPlayback, 'sequential');
  assert.equal(trainingMigrated.training.chordPlayback, 'simultaneous');
  assert.deepEqual(trainingMigrated.training.allowedChordNames, ['Dur-Dreiklang', 'Moll-Dreiklang']);
  assert.equal(trainingMigrated.training.chordAllowInversions, true);
  assert.equal(trainingMigrated.training.autoAdvanceOnHit, true);
  assert.equal(trainingMigrated.training.autoAdvanceDelayMs, 3000);
  assert.equal(trainingMigrated.training.sequenceInfinite, false);
  assert.equal(trainingMigrated.training.sequenceLength, 8);
  assert.equal(trainingMigrated.training.sequenceTempoBpm, 240);
  assert.equal(trainingMigrated.training.sequenceBasePenalty, 1);
  assert.equal(migrateState({ layout: { sideTab: 'training' } }).layout.sideTab, 'training');
  assert.equal(migrateState({ layout: { sideTab: 'tuning' } }).layout.sideTab, 'tuning');
});

test('Export/Import-Envelope unterstützt Roundtrip und lehnt ungültige Daten ab', () => {
  const original = createDefaultState();
  original.tuning.divisionId = '17-tet';
  original.tuning.a4Hz = 442;
  original.training.mode = 'interval';

  const json = serializeExportEnvelope(original);
  const parsedRaw = JSON.parse(json);
  assert.equal(parsedRaw.app, APP_NAME);
  assert.equal(parsedRaw.schemaVersion, SCHEMA_VERSION);

  const imported = parseImportEnvelope(json);
  assert.equal(imported.schemaVersion, SCHEMA_VERSION);
  assert.equal(imported.state.tuning.divisionId, '17-tet');
  assert.equal(imported.state.tuning.a4Hz, 442);
  assert.equal(imported.state.training.mode, 'interval');

  assert.throws(() => parseImportEnvelope(''), SyntaxError);
  assert.throws(() => parseImportEnvelope('{invalid'), SyntaxError);
  assert.throws(
    () => parseImportEnvelope(JSON.stringify({ app: 'OtherApp', schemaVersion: 1, data: {} })),
    /Ungültiger App-Bezeichner/,
  );
  assert.throws(
    () => parseImportEnvelope(JSON.stringify({ app: APP_NAME, schemaVersion: 99, data: {} })),
    /neuer als unterstützt/,
  );
  assert.throws(() => migrateState({ schemaVersion: 99 }), /Nicht unterstützte schemaVersion/);
});
