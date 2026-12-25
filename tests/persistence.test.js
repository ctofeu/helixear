import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultState } from '../public/src/core/state.js';
import { TrainingSession } from '../public/src/training/session.js';
import {
  STATE_STORAGE_KEY,
  clearPersistedState,
  loadPersistedState,
  parseCustomDivisionInput,
  resolveDivisionById,
  savePersistedState,
} from '../public/src/storage/persistence.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, val) => map.set(key, String(val)),
    removeItem: (key) => map.delete(key),
    _map: map,
  };
}

test('savePersistedState, loadPersistedState und clearPersistedState arbeiten fehlerrobust', () => {
  const storage = createMemoryStorage();
  const state = createDefaultState();
  state.tuning.a4Hz = 442;
  state.tuning.customDivisions = [{ id: 'custom-ji', name: 'JI', cents: [0, 702], labels: ['1/1', '3/2'] }];
  state.tuning.divisionId = 'custom-ji';
  state.results = [{ mode: 'absolute', divisionId: '12-tet', score: 0.8, isHit: true, absErrorCents: 20 }];

  const saved = savePersistedState(state, { storage });
  assert.equal(saved.ok, true);

  const loaded = loadPersistedState({ storage });
  assert.equal(loaded.restored, true);
  assert.equal(loaded.state.tuning.a4Hz, 442);
  assert.equal(loaded.state.tuning.divisionId, 'custom-ji');
  assert.equal(loaded.state.results.length, 1);

  // Korruptes JSON
  storage.setItem(STATE_STORAGE_KEY, '{broken');
  const broken = loadPersistedState({ storage });
  assert.equal(broken.restored, false);
  assert.ok(broken.error);
  assert.equal(broken.state.tuning.a4Hz, 440);

  // Inkompatible Schema-Version
  storage.setItem(STATE_STORAGE_KEY, JSON.stringify({ schemaVersion: 99 }));
  const future = loadPersistedState({ storage });
  assert.equal(future.restored, false);
  assert.match(future.error, /schemaVersion/);

  // Löschen
  const cleared = clearPersistedState({ storage });
  assert.equal(storage.getItem(STATE_STORAGE_KEY), null);
  assert.equal(cleared.tuning.a4Hz, 440);
});

test('resolveDivisionById löst Presets, Custom-Teilungen und Fallback korrekt auf', () => {
  const custom = [{ id: 'custom-ji', name: 'JI', cents: [0, 386.3, 702], labels: ['1/1', '5/4', '3/2'] }];
  assert.equal(resolveDivisionById('17-tet', custom).id, '17-tet');
  assert.equal(resolveDivisionById('custom-ji', custom).name, 'JI');
  assert.equal(resolveDivisionById('does-not-exist', custom).id, '12-tet');
});

test('parseCustomDivisionInput unterstützt EDO und Cent-Listen mit Validierung', () => {
  const edo = parseCustomDivisionInput({ name: '31-TET', kind: 'edo', edoSteps: 31 });
  assert.equal(edo.cents.length, 31);
  assert.equal(edo.name, '31-TET');

  const ji = parseCustomDivisionInput({
    name: 'Meine Skala',
    kind: 'cents',
    centsText: '702, 0, 386.3',
    labelsText: 'Q, G, T',
  });
  assert.deepEqual(ji.cents, [0, 386.3, 702]);
  assert.deepEqual(ji.labels, ['G', 'T', 'Q']);

  assert.throws(() => parseCustomDivisionInput({ name: '', kind: 'edo', edoSteps: 12 }), /Namen/);
  assert.throws(() => parseCustomDivisionInput({ name: 'Bad', kind: 'cents', centsText: '' }), /mindestens einen/);
  assert.throws(() => parseCustomDivisionInput({ name: 'Bad', kind: 'cents', centsText: '0, 1200' }), RangeError);
  assert.throws(() => parseCustomDivisionInput({ name: 'Bad', kind: 'cents', centsText: '100, 100' }), RangeError);
});

test('TrainingSession.hydrateHistory rekonstruiert Gesamtstatistik und Streak', () => {
  const session = new TrainingSession();
  session.hydrateHistory([
    { mode: 'absolute', score: 1.0, isHit: true },
    { mode: 'relative', score: -0.5, isHit: false },
    { mode: 'interval', score: 0.5, isHit: true },
    { mode: 'chord', score: 1.0, isHit: true },
  ]);

  const stats = session.getStats();
  assert.equal(stats.totalSteps, 4);
  assert.equal(stats.hits, 3);
  assert.equal(stats.streak, 2);
  assert.ok(Math.abs(stats.avgScore - 0.5) < 1e-6);
});
