import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_PRESETS, applySoundPreset } from '../public/src/audio/presets.js';
import { createDefaultState, migrateState } from '../public/src/core/state.js';
import { computeTrainingBreakdown, buildWeaknessTrainingPatch } from '../public/src/training/analytics.js';
import { TRAINING_PRESETS, applyTrainingPreset } from '../public/src/training/presets.js';

test('SOUND_PRESETS lassen sich sauber anwenden und ergeben valide normalisierte Profile', () => {
  assert.ok(SOUND_PRESETS.length >= 6);

  for (const preset of SOUND_PRESETS) {
    const state = createDefaultState();
    const ok = applySoundPreset(state.synth.answerProfile, preset.id);
    assert.equal(ok, true, `Preset ${preset.id} konnte nicht angewendet werden`);
    const migrated = migrateState(state);
    assert.equal(migrated.synth.answerProfile.waveform, preset.profile.waveform);
    assert.equal(migrated.synth.answerProfile.filter.type, preset.profile.filter.type);
    assert.equal(migrated.synth.answerProfile.adsr.attackSec, preset.profile.adsr.attackSec);
  }

  assert.equal(applySoundPreset(createDefaultState().synth.answerProfile, 'does-not-exist'), false);
});

test('computeTrainingBreakdown gruppiert nach Modus und sortiert Schwächen aufsteigend nach Ø Score', () => {
  const breakdown = computeTrainingBreakdown([
    { mode: 'interval', itemKey: 'Reine Quinte', score: 0.9, absErrorCents: 10, isHit: true },
    { mode: 'interval', itemKey: 'Reine Quinte', score: 0.7, absErrorCents: 30, isHit: true },
    { mode: 'interval', itemKey: 'Tritonus', score: -0.4, absErrorCents: 140, isHit: false },
    { mode: 'chord', itemKey: 'Dur-Dreiklang', score: 0.5, absErrorCents: 50, isHit: true },
    { mode: 'chord', itemKey: 'Verminderter Dreiklang', score: -0.8, absErrorCents: 180, isHit: false },
  ]);

  assert.equal(breakdown.total, 5);
  assert.equal(breakdown.hits, 3);
  assert.ok(Math.abs(breakdown.hitRate - 0.6) < 1e-6);
  assert.equal(breakdown.byMode.length, 2);
  assert.equal(breakdown.byMode[0].key, 'chord');
  assert.equal(breakdown.byMode[1].key, 'interval');

  assert.equal(breakdown.byItem[0].key, 'Verminderter Dreiklang');
  assert.equal(breakdown.byItem[1].key, 'Tritonus');
  assert.equal(breakdown.byItem[breakdown.byItem.length - 1].key, 'Reine Quinte');
  assert.ok(Math.abs(breakdown.byItem[breakdown.byItem.length - 1].avgAbsErrorCents - 20) < 1e-6);

  const empty = computeTrainingBreakdown([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.byMode.length, 0);
  assert.equal(empty.byItem.length, 0);
});

test('TRAINING_PRESETS und buildWeaknessTrainingPatch liefern valide Trainings-Zustände', () => {
  assert.ok(TRAINING_PRESETS.length >= 5);
  for (const preset of TRAINING_PRESETS) {
    const state = createDefaultState();
    const res = applyTrainingPreset(state, preset.id);
    assert.equal(res.applied, true);
    const migrated = migrateState(state);
    assert.equal(migrated.training.mode, preset.training.mode);
    assert.equal(migrated.tuning.divisionId, preset.tuning.divisionId);
  }
  assert.equal(applyTrainingPreset(createDefaultState(), 'unknown').applied, false);

  const ivPatch = buildWeaknessTrainingPatch([
    { key: 'Tritonus', mode: 'interval' },
    { key: 'Reine Quinte', mode: 'interval' },
  ]);
  assert.equal(ivPatch.mode, 'interval');
  assert.deepEqual(ivPatch.allowedIntervalCents, [600, 700]);
  assert.equal(ivPatch.minIntervalCents, 600);
  assert.equal(ivPatch.maxIntervalCents, 700);

  const chPatch = buildWeaknessTrainingPatch([
    { key: 'Dom7-Akkord', mode: 'chord' },
    { key: 'Verminderter Dreiklang', mode: 'chord' },
  ]);
  assert.equal(chPatch.mode, 'chord');
  assert.deepEqual(chPatch.allowedChordNames, ['Dom7-Akkord', 'Verminderter Dreiklang']);

  const notePatch = buildWeaknessTrainingPatch([{ key: 'A4', mode: 'absolute' }]);
  assert.equal(notePatch.mode, 'absolute');
});
