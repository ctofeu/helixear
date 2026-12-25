import test from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_PRESETS, applySoundPreset } from '../public/src/audio/presets.js';
import { createDefaultState, migrateState } from '../public/src/core/state.js';
import { computeTrainingBreakdown } from '../public/src/training/analytics.js';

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
