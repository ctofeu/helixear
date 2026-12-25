import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS } from '../public/src/core/tuning.js';
import { generateTask } from '../public/src/training/generators.js';
import { TrainingSession } from '../public/src/training/session.js';

const EPS = 1e-6;

function makeFixedRng(values) {
  let i = 0;
  return () => {
    const val = values[i % values.length];
    i += 1;
    return val;
  };
}

test('generateTask erzeugt gültige Aufgaben für alle 5 Modi in 12-TET und 17-TET', () => {
  const rng = makeFixedRng([0.2, 0.7, 0.4, 0.85, 0.1]);

  for (const division of [PRESET_DIVISIONS['12-tet'], PRESET_DIVISIONS['17-tet']]) {
    const abs = generateTask({ mode: 'absolute', division, rng });
    assert.equal(abs.promptNotes.length, 1);
    assert.equal(abs.highlightedNodes.length, 0);

    const rel = generateTask({ mode: 'relative', division, rng });
    assert.equal(rel.promptNotes.length, 2);
    assert.deepEqual(rel.highlightedNodes, [rel.referenceCents]);
    assert.notEqual(rel.targetCents, rel.referenceCents);

    const seq = generateTask({ mode: 'sequence', division, sequenceLength: 4, rng });
    assert.equal(seq.sequenceNotes.length, 4);
    assert.deepEqual(seq.highlightedNodes, [seq.sequenceNotes[0]]);

    const iv = generateTask({ mode: 'interval', division, rng });
    assert.equal(iv.promptNotes.length, 2);
    assert.ok(Math.abs(iv.targetDeltaCents) > 0);

    const ch = generateTask({ mode: 'chord', division, rng });
    assert.ok(ch.targetDeltas.length >= 3);
    assert.equal(ch.promptNotes.length, ch.targetDeltas.length);
  }
});

test('TrainingSession bewertet absolutes und relatives Gehör inkl. Oktaväquivalenz', () => {
  const session = new TrainingSession({ neutralityCents: 100, octaveEquivalent: false, maxRetriesPerStep: 1 });
  session.setTaskForTesting({
    mode: 'absolute',
    label: 'A4',
    promptNotes: [5700],
    highlightedNodes: [],
    targetCents: 5700,
    expectedVoiceCount: 1,
  });

  const partial = session.submitNote(5750);
  assert.equal(partial.outcome, 'hit');
  assert.ok(Math.abs(partial.score - 0.5) < EPS);

  // Oktaväquivalenz aus -> Oktave höher ist Miss (Retry)
  session.setTaskForTesting({
    mode: 'relative',
    label: 'C4 -> E4',
    promptNotes: [4800, 5200],
    highlightedNodes: [4800],
    referenceCents: 4800,
    targetCents: 5200,
    expectedVoiceCount: 1,
  });
  const miss = session.submitNote(6400);
  assert.equal(miss.outcome, 'retry');

  // Oktaväquivalenz an -> Oktave höher ist exakter Treffer
  session.updateConfig({ octaveEquivalent: true });
  const eqHit = session.submitNote(6400);
  assert.equal(eqHit.outcome, 'hit');
  assert.ok(Math.abs(eqHit.score - 1.0) < EPS);
});

test('TrainingSession schaltet Sequenz-Schritte nach Treffern nacheinander frei', () => {
  const session = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 1 });
  session.setTaskForTesting({
    mode: 'sequence',
    label: 'Seq',
    promptNotes: [4800, 5000, 5200],
    highlightedNodes: [4800],
    sequenceNotes: [4800, 5000, 5200],
    stepIndex: 0,
    targetCents: 5000,
    expectedVoiceCount: 1,
  });

  const step1 = session.submitNote(5000);
  assert.equal(step1.outcome, 'sequence_step');
  assert.deepEqual(step1.prompt.highlightedNodes, [5000]);

  const done = session.submitNote(5200);
  assert.equal(done.outcome, 'hit');
  assert.equal(done.prompt.status, 'solved');
  assert.equal(session.getStats().hits, 2);
});

test('Intervalle funktionieren per Relativ-Klick (transponiert) und per 2-Finger-Multitouch', () => {
  const session = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 1 });
  session.setTaskForTesting({
    mode: 'interval',
    label: 'Reine Quinte aufwärts',
    promptNotes: [4800, 5500],
    highlightedNodes: [],
    rootCents: 4800,
    targetDeltaCents: 700,
    expectedVoiceCount: 2,
  });

  // Sequentieller Relativ-Klick auf ganz anderem Anker (D4 -> A4)
  const anchor = session.submitNote(5000);
  assert.equal(anchor.outcome, 'anchor');
  assert.equal(anchor.prompt.anchorCents, 5000);

  const hit = session.submitNote(5700);
  assert.equal(hit.outcome, 'hit');
  assert.ok(Math.abs(hit.score - 1.0) < EPS);

  // Gleichzeitiges 2-Finger-Multitouch (transponiert: F4 + C5)
  session.setTaskForTesting({
    mode: 'interval',
    label: 'Reine Quinte aufwärts',
    promptNotes: [4800, 5500],
    highlightedNodes: [],
    rootCents: 4800,
    targetDeltaCents: 700,
    expectedVoiceCount: 2,
  });
  const multiHit = session.submitChord([6000, 5300]);
  assert.equal(multiHit.outcome, 'hit');
  assert.ok(Math.abs(multiHit.score - 1.0) < EPS);
});

test('Akkorde funktionieren per Multitouch (Reihenfolge egal, transponiert) und Relativ-Klick', () => {
  const session = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 1 });
  const chordTask = {
    mode: 'chord',
    label: 'Dur-Dreiklang',
    promptNotes: [4800, 5200, 5500],
    highlightedNodes: [],
    rootCents: 4800,
    targetDeltas: [0, 400, 700],
    expectedVoiceCount: 3,
  };

  session.setTaskForTesting(chordTask);
  // Transponiert auf D-Dur in umgekehrter Finger-Reihenfolge
  const hit = session.submitChord([5700, 5000, 5400]);
  assert.equal(hit.outcome, 'hit');
  assert.ok(Math.abs(hit.score - 1.0) < EPS);

  // Sequentieller Relativ-Klick auf E-Dur
  session.setTaskForTesting(chordTask);
  assert.equal(session.submitNote(5200).outcome, 'collecting');
  assert.equal(session.submitNote(5600).outcome, 'collecting');
  const seqHit = session.submitNote(5900);
  assert.equal(seqHit.outcome, 'hit');

  // Überschüssiger Ton reduziert Score -> kein Treffer
  session.setTaskForTesting(chordTask);
  const extra = session.submitChord([4800, 5200, 5500, 6100]);
  assert.equal(extra.isHit, false);
  assert.equal(extra.extraCount, 1);
});

test('Retry-Exhausted-Verhalten unterstützt reveal, repeat und adaptive', () => {
  const task = {
    mode: 'absolute',
    label: 'A4',
    promptNotes: [5700],
    highlightedNodes: [],
    targetCents: 5700,
    expectedVoiceCount: 1,
  };

  // reveal
  const sReveal = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 1, retryExhaustedBehavior: 'reveal' });
  sReveal.setTaskForTesting(task);
  assert.equal(sReveal.submitNote(4800).outcome, 'retry');
  const revealed = sReveal.submitNote(4800);
  assert.equal(revealed.outcome, 'revealed');
  assert.deepEqual(revealed.prompt.revealedNodes, [5700]);

  // repeat
  const sRepeat = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 0, retryExhaustedBehavior: 'repeat' });
  sRepeat.setTaskForTesting(task);
  const rep = sRepeat.submitNote(4800);
  assert.equal(rep.outcome, 'repeat');
  assert.equal(rep.prompt.status, 'active');

  // adaptive
  const sAdapt = new TrainingSession({ neutralityCents: 100, maxRetriesPerStep: 0, retryExhaustedBehavior: 'adaptive' });
  sAdapt.setTaskForTesting(task);
  const adapt = sAdapt.submitNote(4800);
  assert.equal(adapt.outcome, 'adaptive');
  assert.equal(adapt.newNeutralityCents, 150);
  assert.equal(adapt.prompt.effectiveNeutralityCents, 150);
});
