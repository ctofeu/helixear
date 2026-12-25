import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import { mapKeyCodeToStep } from '../public/src/input/keyboard-controller.js';

const EPS = 1e-6;

test('mapKeyCodeToStep bildet Tastencodes korrekt auf 12-TET und 17-TET ab', () => {
  const c4 = mapKeyCodeToStep('KeyA', 4, PRESET_DIVISIONS['12-tet']);
  assert.equal(c4.absCents, 4800);
  assert.equal(c4.label, 'C');
  assert.equal(c4.octave, 4);

  const cs4 = mapKeyCodeToStep('KeyW', 4, PRESET_DIVISIONS['12-tet']);
  assert.equal(cs4.absCents, 4900);
  assert.equal(cs4.label, 'C#');

  const c5 = mapKeyCodeToStep('KeyK', 4, PRESET_DIVISIONS['12-tet']);
  assert.equal(c5.absCents, 6000);
  assert.equal(c5.octave, 5);
  assert.equal(c5.label, 'C');

  const ds5 = mapKeyCodeToStep('KeyP', 4, PRESET_DIVISIONS['12-tet']);
  assert.equal(ds5.absCents, 6300);
  assert.equal(ds5.octave, 5);

  const step17 = mapKeyCodeToStep('KeyW', 4, PRESET_DIVISIONS['17-tet']);
  assert.ok(Math.abs(step17.absCents - (4800 + 1200 / 17)) < EPS);
  assert.equal(step17.label, '1/17');

  assert.equal(mapKeyCodeToStep('Space', 4, PRESET_DIVISIONS['12-tet']), null);
});
