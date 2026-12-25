import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCentError,
  evaluateChordAnswer,
  evaluateNoteAnswer,
  scoreCentDeviation,
} from '../public/src/core/scoring.js';

const EPS = 1e-9;

test('scoreCentDeviation folgt exakt der Formel aus SPECS.md', () => {
  assert.ok(Math.abs(scoreCentDeviation(0, 100) - 1.0) < EPS);
  assert.ok(Math.abs(scoreCentDeviation(50, 100) - 0.5) < EPS);
  assert.ok(Math.abs(scoreCentDeviation(100, 100) - 0.0) < EPS);
  assert.ok(Math.abs(scoreCentDeviation(150, 100) - -0.5) < EPS);
  assert.ok(Math.abs(scoreCentDeviation(200, 100) - -1.0) < EPS);
  assert.ok(Math.abs(scoreCentDeviation(450, 100) - -1.0) < EPS);

  assert.throws(() => scoreCentDeviation(10, 0), RangeError);
  assert.throws(() => scoreCentDeviation(10, -50), RangeError);
});

test('computeCentError und evaluateNoteAnswer unterstützen Oktaväquivalenz', () => {
  assert.equal(computeCentError(6000, 4800, { octaveEquivalent: false }), 1200);
  assert.equal(computeCentError(6000, 4800, { octaveEquivalent: true }), 0);
  assert.equal(computeCentError(5990, 4800, { octaveEquivalent: true }), -10);

  const exact = evaluateNoteAnswer({
    actualCents: 6025,
    targetCents: 4800,
    neutralityCents: 100,
    octaveEquivalent: true,
  });
  assert.equal(exact.signedErrorCents, 25);
  assert.equal(exact.absErrorCents, 25);
  assert.ok(Math.abs(exact.score - 0.75) < EPS);
  assert.equal(exact.isHit, true);
  assert.equal(exact.isNeutralOrBetter, true);

  const neutral = evaluateNoteAnswer({ actualCents: 4900, targetCents: 4800, neutralityCents: 100 });
  assert.equal(neutral.score, 0);
  assert.equal(neutral.isHit, false);
  assert.equal(neutral.isNeutralOrBetter, true);
});

test('evaluateChordAnswer matcht optimal und bestraft fehlende sowie überschüssige Stimmen', () => {
  const perfect = evaluateChordAnswer({
    targetCentsList: [4800, 5200, 5500],
    actualCentsList: [5500, 4800, 5200],
    neutralityCents: 100,
  });
  assert.ok(Math.abs(perfect.score - 1.0) < EPS);
  assert.equal(perfect.missingTargets.length, 0);
  assert.equal(perfect.extraCount, 0);
  assert.equal(perfect.isHit, true);

  const missingOne = evaluateChordAnswer({
    targetCentsList: [4800, 5200, 5500],
    actualCentsList: [4800, 5200],
    neutralityCents: 100,
  });
  // (1 + 1 - 1) / 3 = 1/3
  assert.ok(Math.abs(missingOne.score - 1 / 3) < EPS);
  assert.deepEqual(missingOne.missingTargets, [5500]);
  assert.equal(missingOne.extraCount, 0);
  assert.equal(missingOne.isHit, false);

  const extraOne = evaluateChordAnswer({
    targetCentsList: [4800, 5200],
    actualCentsList: [4800, 5200, 5500],
    neutralityCents: 100,
  });
  // (1 + 1 - 1) / 3 = 1/3
  assert.ok(Math.abs(extraOne.score - 1 / 3) < EPS);
  assert.equal(extraOne.missingTargets.length, 0);
  assert.equal(extraOne.extraCount, 1);
  assert.equal(extraOne.isHit, false);

  const octaveEq = evaluateChordAnswer({
    targetCentsList: [4800, 5200, 5500],
    actualCentsList: [6000, 6400, 4300],
    neutralityCents: 100,
    octaveEquivalent: true,
  });
  assert.ok(Math.abs(octaveEq.score - 1.0) < EPS);
  assert.equal(octaveEq.isHit, true);
});
