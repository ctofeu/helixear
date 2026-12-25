import { CENTS_PER_OCTAVE, PRESET_DIVISIONS } from '../core/tuning.js';

export const INTERVAL_CATALOG_12 = Object.freeze([
  { name: 'Kleine Sekunde', cents: 100 },
  { name: 'Große Sekunde', cents: 200 },
  { name: 'Kleine Terz', cents: 300 },
  { name: 'Große Terz', cents: 400 },
  { name: 'Reine Quarte', cents: 500 },
  { name: 'Tritonus', cents: 600 },
  { name: 'Reine Quinte', cents: 700 },
  { name: 'Kleine Sexte', cents: 800 },
  { name: 'Große Sexte', cents: 900 },
  { name: 'Kleine Septime', cents: 1000 },
  { name: 'Große Septime', cents: 1100 },
  { name: 'Oktave', cents: 1200 },
]);

export const CHORD_CATALOG_12 = Object.freeze([
  { name: 'Dur-Dreiklang', deltas: [0, 400, 700] },
  { name: 'Moll-Dreiklang', deltas: [0, 300, 700] },
  { name: 'Verminderter Dreiklang', deltas: [0, 300, 600] },
  { name: 'Übermäßiger Dreiklang', deltas: [0, 400, 800] },
  { name: 'Sus4-Akkord', deltas: [0, 500, 700] },
  { name: 'Maj7-Akkord', deltas: [0, 400, 700, 1100] },
  { name: 'Min7-Akkord', deltas: [0, 300, 700, 1000] },
  { name: 'Dom7-Akkord', deltas: [0, 400, 700, 1000] },
]);

function pickIndex(length, rng) {
  const r = Math.min(0.9999999, Math.max(0, Number(rng()) || 0));
  return Math.floor(r * length);
}

function pickRandom(items, rng) {
  return items[pickIndex(items.length, rng)];
}

export function buildScalePool(division = PRESET_DIVISIONS['12-tet'], minOctave = 3, maxOctave = 5) {
  const lo = Math.min(minOctave, maxOctave);
  const hi = Math.max(minOctave, maxOctave);
  const pool = [];

  for (let octave = lo; octave <= hi; octave += 1) {
    for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
      pool.push({
        absCents: octave * CENTS_PER_OCTAVE + division.cents[stepIndex],
        octave,
        stepIndex,
        label: division.labels?.[stepIndex] ?? `${stepIndex}`,
      });
    }
  }

  return pool;
}

function isTwelveTet(division) {
  return division?.id === '12-tet' || (division?.isEdo && division?.stepsPerOctave === 12);
}

function noteLabelForPoolEntry(entry) {
  return `${entry.label}${entry.octave}`;
}

export function generateTask({
  mode,
  division = PRESET_DIVISIONS['12-tet'],
  minOctave = 3,
  maxOctave = 5,
  sequenceLength = 4,
  rng = Math.random,
}) {
  const pool = buildScalePool(division, minOctave, maxOctave);
  if (pool.length === 0) {
    throw new Error('Tonraum-Pool ist leer.');
  }

  if (mode === 'absolute') {
    const target = pickRandom(pool, rng);
    return {
      mode,
      label: `Absolut: finde ${noteLabelForPoolEntry(target)}`,
      promptNotes: [target.absCents],
      highlightedNodes: [],
      targetCents: target.absCents,
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'relative') {
    const refIdx = pickIndex(pool.length, rng);
    const ref = pool[refIdx];
    const candidates = pool.filter((entry) => Math.abs(entry.absCents - ref.absCents) > 1e-6);
    const target = candidates.length > 0 ? pickRandom(candidates, rng) : ref;
    return {
      mode,
      label: `Relativ: Vorgabe ${noteLabelForPoolEntry(ref)} leuchtet auf — spiele den Folgeton`,
      promptNotes: [ref.absCents, target.absCents],
      highlightedNodes: [ref.absCents],
      referenceCents: ref.absCents,
      targetCents: target.absCents,
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'sequence') {
    const len = Math.max(2, Math.min(8, Math.round(sequenceLength)));
    const sequenceNotes = [];
    for (let i = 0; i < len; i += 1) {
      const prev = sequenceNotes[sequenceNotes.length - 1];
      const candidates = prev === undefined
        ? pool
        : pool.filter((entry) => Math.abs(entry.absCents - prev) > 1e-6);
      const chosen = pickRandom(candidates.length > 0 ? candidates : pool, rng);
      sequenceNotes.push(chosen.absCents);
    }

    return {
      mode,
      label: `Sequenz (Schritt 1/${len - 1}): Startton leuchtet auf`,
      promptNotes: sequenceNotes,
      highlightedNodes: [sequenceNotes[0]],
      sequenceNotes,
      stepIndex: 0,
      targetCents: sequenceNotes[1],
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'interval') {
    const minCents = pool[0].absCents;
    const maxCents = pool[pool.length - 1].absCents;
    const ascending = rng() >= 0.35;

    let deltaName;
    let absDelta;
    if (isTwelveTet(division)) {
      const item = pickRandom(INTERVAL_CATALOG_12, rng);
      deltaName = item.name;
      absDelta = item.cents;
    } else {
      const steps = division.stepsPerOctave;
      const stepDelta = 1 + pickIndex(Math.max(1, steps), rng);
      absDelta = (stepDelta * CENTS_PER_OCTAVE) / steps;
      deltaName = `${stepDelta} Schritte (${Math.round(absDelta)}¢)`;
    }

    const signedDelta = ascending ? absDelta : -absDelta;
    const validRoots = pool.filter((entry) => {
      const second = entry.absCents + signedDelta;
      return second >= minCents - 1e-6 && second <= maxCents + 1e-6;
    });
    const root = pickRandom(validRoots.length > 0 ? validRoots : pool, rng);
    const dirLabel = ascending ? 'aufwärts' : 'abwärts';

    return {
      mode,
      label: `Intervall (${dirLabel}): Anker setzen, dann Delta spielen`,
      detail: `${deltaName} ${dirLabel}`,
      promptNotes: [root.absCents, root.absCents + signedDelta],
      highlightedNodes: [],
      rootCents: root.absCents,
      targetDeltaCents: signedDelta,
      expectedVoiceCount: 2,
    };
  }

  if (mode === 'chord') {
    const minCents = pool[0].absCents;
    const maxCents = pool[pool.length - 1].absCents;

    let chordName;
    let deltas;
    if (isTwelveTet(division)) {
      const item = pickRandom(CHORD_CATALOG_12, rng);
      chordName = item.name;
      deltas = item.deltas.slice();
    } else {
      const stepSize = CENTS_PER_OCTAVE / division.stepsPerOctave;
      const third = Math.max(1, Math.round(division.stepsPerOctave * (4 / 12)));
      const fifth = Math.max(third + 1, Math.round(division.stepsPerOctave * (7 / 12)));
      deltas = [0, third * stepSize, fifth * stepSize];
      chordName = `Dreiklang (${third}/${fifth}-Stufen)`;
    }

    const span = Math.max(...deltas);
    const validRoots = pool.filter((entry) => entry.absCents >= minCents && entry.absCents + span <= maxCents + 1e-6);
    const root = pickRandom(validRoots.length > 0 ? validRoots : pool, rng);

    return {
      mode,
      label: `Akkord (${deltas.length} Töne): gleichzeitig (Multitouch) oder relativ klicken`,
      detail: chordName,
      promptNotes: deltas.map((d) => root.absCents + d),
      highlightedNodes: [],
      rootCents: root.absCents,
      targetDeltas: deltas,
      expectedVoiceCount: deltas.length,
    };
  }

  throw new TypeError(`Unbekannter Trainingsmodus: ${mode}`);
}
