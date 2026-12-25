import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESET_DIVISIONS, buildOvertoneNodes } from '../public/src/core/tuning.js';
import { describeInterval, generateTask, invertChordDeltas } from '../public/src/training/generators.js';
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

test('Helix-Präambel: alle Trainingsmodi bleiben strikt innerhalb der aktuellen Helix (inkl. Oberton-Pool)', () => {
  const rng = makeFixedRng([0.13, 0.57, 0.89, 0.31, 0.73]);
  const div12 = PRESET_DIVISIONS['12-tet'];
  const minCents = 4800; // C4
  const maxCents = 6000; // C5

  for (const mode of ['absolute', 'relative', 'sequence', 'interval', 'chord']) {
    for (let i = 0; i < 8; i += 1) {
      const task = generateTask({ mode, division: div12, minCents, maxCents, sequenceInfinite: mode === 'sequence', rng });
      for (const note of task.promptNotes) {
        assert.ok(note >= minCents - EPS && note <= maxCents + EPS, `${mode}: ${note} außerhalb [${minCents}, ${maxCents}]`);
      }
    }
  }

  // Oberton-Pool
  const overtoneNodes = buildOvertoneNodes({ rootCents: 2400, minPartial: 1, maxPartial: 8, minCents: 2400, maxCents: 6000 });
  const allowedSet = overtoneNodes.map((n) => n.absCents);
  for (const mode of ['absolute', 'relative', 'sequence', 'interval', 'chord']) {
    const task = generateTask({
      mode,
      division: div12,
      minCents: 2400,
      maxCents: 6000,
      overtoneNodes,
      sequenceInfinite: mode === 'sequence',
      rng,
    });
    for (const note of task.promptNotes) {
      assert.ok(allowedSet.some((c) => Math.abs(c - note) < 0.01), `${mode}: Oberton ${note} nicht im Pool`);
    }
  }
});

test('Einschränkungen: absoluter Bereich, Intervallrichtung/-spanne/-chips & describeInterval', () => {
  const rng = makeFixedRng([0.15, 0.45, 0.75, 0.25, 0.65, 0.95]);
  const div12 = PRESET_DIVISIONS['12-tet'];

  // Absolutes Gehör eingeschränkt auf E4..G4 (5200..5500)
  for (let i = 0; i < 12; i += 1) {
    const t = generateTask({
      mode: 'absolute',
      division: div12,
      minCents: 3600,
      maxCents: 7200,
      absoluteMinCents: 5200,
      absoluteMaxCents: 5500,
      rng,
    });
    assert.ok(t.targetCents >= 5200 && t.targetCents <= 5500);
  }

  // Relativ & Intervall nur aufwärts, nur Quinte (700¢) oder Terz (400¢)
  for (const mode of ['relative', 'interval']) {
    for (let i = 0; i < 10; i += 1) {
      const t = generateTask({
        mode,
        division: div12,
        minCents: 4800,
        maxCents: 6700,
        intervalDirection: 'up',
        minIntervalCents: 300,
        maxIntervalCents: 800,
        allowedIntervalCents: [400, 700],
        intervalPlayback: 'sequential',
        rng,
      });
      const delta = t.promptNotes[1] - t.promptNotes[0];
      assert.ok(delta === 400 || delta === 700, `${mode}: unerwartetes Delta ${delta}`);
      assert.ok(t.detail && (t.detail.includes('Große Terz') || t.detail.includes('Reine Quinte')));
    }
  }

  // describeInterval-Formatierungen
  assert.equal(describeInterval(0, div12), 'Prime (Einklang, 0¢)');
  assert.equal(describeInterval(700, div12), 'Reine Quinte aufwärts (+700¢)');
  assert.equal(describeInterval(-300, div12), 'Kleine Terz abwärts (-300¢)');
  assert.equal(describeInterval(700, div12, { simultaneous: true }), 'Reine Quinte (700¢, gleichzeitig)');
  assert.equal(describeInterval(1400, div12), 'Große None aufwärts (+1400¢)');
  assert.ok(describeInterval(1200 / 17 * 5, PRESET_DIVISIONS['17-tet']).includes('5 Stufen'));
});

test('Intervalle (geordnet vs. gleichzeitig) und Akkorde (Arpeggio) nutzen Anker exakt wie gewünscht', () => {
  const rng = makeFixedRng([0.2, 0.6, 0.35]);
  const div12 = PRESET_DIVISIONS['12-tet'];

  // Geordnetes Intervall: 1. Ton leuchtet, direkter Einzel-Klick löst ohne Relativ-Klick
  const seqTask = generateTask({
    mode: 'interval',
    division: div12,
    minCents: 4800,
    maxCents: 6000,
    intervalPlayback: 'sequential',
    rng,
  });
  assert.deepEqual(seqTask.highlightedNodes, [seqTask.promptNotes[0]]);
  assert.equal(seqTask.isRelative, false);

  const sOrd = new TrainingSession({ neutralityCents: 100 });
  sOrd.setTaskForTesting(seqTask);
  const ordHit = sOrd.submitNote(seqTask.targetCents);
  assert.equal(ordHit.outcome, 'hit');
  assert.ok(ordHit.prompt.detail.length > 0);

  // Gleichzeitiges Intervall: kein Anker, reihenfolgeunabhängiger Relativ-Treffer
  const simTask = generateTask({
    mode: 'interval',
    division: div12,
    minCents: 4800,
    maxCents: 6000,
    intervalPlayback: 'simultaneous',
    rng,
  });
  assert.deepEqual(simTask.highlightedNodes, []);
  assert.equal(simTask.isRelative, true);
  assert.ok(simTask.detail.includes('gleichzeitig'));

  const sSim = new TrainingSession({ neutralityCents: 100 });
  sSim.setTaskForTesting(simTask);
  assert.equal(sSim.submitNote(5000).outcome, 'anchor');
  const downHit = sSim.submitNote(5000 - simTask.targetDeltaCents);
  assert.equal(downHit.outcome, 'hit');

  // Arpeggio-Akkord: 1. Ton leuchtet, restliche Töne direkt ohne Relativ-Klick spielen
  const arpTask = generateTask({
    mode: 'chord',
    division: div12,
    minCents: 4800,
    maxCents: 6700,
    chordPlayback: 'arpeggio',
    rng,
  });
  assert.deepEqual(arpTask.highlightedNodes, [arpTask.promptNotes[0]]);
  assert.equal(arpTask.isRelative, false);
  assert.equal(arpTask.expectedVoiceCount, arpTask.targetNotes.length);

  const sArp = new TrainingSession({ neutralityCents: 100 });
  sArp.setTaskForTesting(arpTask);
  const arpHit = sArp.submitChord(arpTask.targetNotes);
  assert.equal(arpHit.outcome, 'hit');
});

test('Endlos-Sequenz schiebt Basiston weiter, zieht Basiston-Strafe ab und setzt sie pro Schritt zurück', () => {
  const rng = makeFixedRng([0.2, 0.7, 0.4, 0.85, 0.1]);
  const session = new TrainingSession({
    neutralityCents: 100,
    sequenceInfinite: true,
    sequenceBasePenalty: 0.25,
    minIntervalCents: 100,
    maxIntervalCents: 1200,
  }, { rng });
  session.setHelixContext({ minCents: 4800, maxCents: 6000 });

  const initial = session.start('sequence', PRESET_DIVISIONS['12-tet']);
  assert.equal(initial.infinite, true);
  assert.deepEqual(initial.highlightedNodes, [initial.referenceCents]);
  const firstTarget = initial.targetCents;

  // Basiston-Replay mit Strafe (-0.25)
  const replay = session.requestBaseToneReplay();
  assert.equal(replay.active, true);
  assert.deepEqual(replay.notes, [initial.referenceCents, firstTarget]);
  assert.ok(Math.abs(replay.penaltyApplied - 0.25) < EPS);

  const step1 = session.submitNote(firstTarget);
  assert.equal(step1.outcome, 'sequence_step');
  assert.ok(Math.abs(step1.score - 0.75) < EPS);
  assert.ok(Math.abs(step1.penaltyApplied - 0.25) < EPS);
  assert.ok(step1.solvedDetail.length > 0);
  assert.deepEqual(step1.prompt.highlightedNodes, [firstTarget]);
  assert.equal(step1.prompt.stepPenalty, 0);

  // Nächster Schritt ohne Strafe -> wieder voller Score (+1.00) und läuft unendlich weiter
  const step2 = session.submitNote(step1.prompt.targetCents);
  assert.equal(step2.outcome, 'sequence_step');
  assert.ok(Math.abs(step2.score - 1.0) < EPS);
  assert.equal(step2.prompt.status, 'active');
  assert.equal(step2.prompt.infinite, true);
});

test('Akkord-Filter, Umkehrungen und itemKey-Aufzeichnung in der Historie', () => {
  // invertChordDeltas
  assert.deepEqual(invertChordDeltas([0, 400, 700], 0), [0, 400, 700]);
  assert.deepEqual(invertChordDeltas([0, 400, 700], 1), [0, 300, 800]);
  assert.deepEqual(invertChordDeltas([0, 400, 700], 2), [0, 500, 900]);

  const rng = makeFixedRng([0.1, 0.4, 0.7, 0.9, 0.25, 0.55]);
  const div12 = PRESET_DIVISIONS['12-tet'];

  for (let i = 0; i < 12; i += 1) {
    const task = generateTask({
      mode: 'chord',
      division: div12,
      minCents: 3600,
      maxCents: 7200,
      allowedChordNames: ['Dur-Dreiklang', 'Moll-Dreiklang'],
      chordAllowInversions: true,
      rng,
    });
    assert.ok(task.itemKey === 'Dur-Dreiklang' || task.itemKey === 'Moll-Dreiklang');
    assert.ok(task.detail.startsWith(task.itemKey));
  }

  // itemKey wird in session.history gespeichert
  const session = new TrainingSession({ neutralityCents: 100 });
  const iv = generateTask({
    mode: 'interval',
    division: div12,
    minCents: 4800,
    maxCents: 6700,
    intervalDirection: 'up',
    allowedIntervalCents: [700],
    intervalPlayback: 'sequential',
    rng,
  });
  session.setTaskForTesting(iv);
  session.submitNote(iv.targetCents);
  const hist = session.getStats().history;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].itemKey, 'Reine Quinte');
  assert.ok(hist[0].detail.includes('Reine Quinte'));
});
