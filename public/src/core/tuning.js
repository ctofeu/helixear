export const DEFAULT_A4_HZ = 440;
export const CENTS_PER_OCTAVE = 1200;
export const A4_ABS_CENTS = 5700; // C0 = 0, C4 = 4800, A4 = 5700
export const OVERTONE_DIVISION_ID = 'overtones';

export const NOTE_NAMES_12 = Object.freeze([
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
]);

export function createEdoDivision(stepsPerOctave, id = `${stepsPerOctave}-tet`, name = `${stepsPerOctave}-TET`) {
  if (!Number.isInteger(stepsPerOctave) || stepsPerOctave < 1 || stepsPerOctave > 72) {
    throw new RangeError(`stepsPerOctave muss eine Ganzzahl zwischen 1 und 72 sein (erhalten: ${stepsPerOctave}).`);
  }

  const cents = [];
  const labels = [];
  for (let i = 0; i < stepsPerOctave; i += 1) {
    cents.push((i * CENTS_PER_OCTAVE) / stepsPerOctave);
    labels.push(stepsPerOctave === 12 ? NOTE_NAMES_12[i] : `${i}/${stepsPerOctave}`);
  }

  return Object.freeze({
    id: String(id),
    name: String(name),
    isEdo: true,
    stepsPerOctave,
    cents: Object.freeze(cents),
    labels: Object.freeze(labels),
  });
}

export function createCustomDivision({ id, name, cents, labels } = {}) {
  if (!Array.isArray(cents) || cents.length === 0) {
    throw new TypeError('Eine benutzerdefinierte Teilung benötigt ein nicht-leeres Array "cents".');
  }

  const entries = [];
  const seen = new Set();

  for (let i = 0; i < cents.length; i += 1) {
    const value = Number(cents[i]);
    if (!Number.isFinite(value) || value < 0 || value >= CENTS_PER_OCTAVE) {
      throw new RangeError(`Cent-Wert muss in [0, ${CENTS_PER_OCTAVE}) liegen (erhalten: ${cents[i]}).`);
    }
    const key = value.toFixed(6);
    if (seen.has(key)) {
      throw new RangeError(`Doppelter Cent-Wert in benutzerdefinierter Teilung: ${value}.`);
    }
    seen.add(key);

    const rawLabel = Array.isArray(labels) && labels[i] !== undefined ? String(labels[i]).trim() : '';
    entries.push({ cent: value, label: rawLabel || `${Math.round(value)}¢` });
  }

  entries.sort((a, b) => a.cent - b.cent);

  const normalizedId = String(id ?? '').trim() || 'custom';
  const normalizedName = String(name ?? '').trim() || 'Eigene Teilung';

  return Object.freeze({
    id: normalizedId,
    name: normalizedName,
    isEdo: false,
    stepsPerOctave: entries.length,
    cents: Object.freeze(entries.map((entry) => entry.cent)),
    labels: Object.freeze(entries.map((entry) => entry.label)),
  });
}

export const PRESET_DIVISIONS = Object.freeze({
  '12-tet': createEdoDivision(12, '12-tet', '12-TET'),
  '17-tet': createEdoDivision(17, '17-tet', '17-TET'),
  '19-tet': createEdoDivision(19, '19-tet', '19-TET'),
  '24-tet': createEdoDivision(24, '24-tet', '24-TET'),
});

export function centsToFrequency(absCents, { a4Hz = DEFAULT_A4_HZ, microOffsetCents = 0 } = {}) {
  const effectiveCents = absCents + microOffsetCents;
  return a4Hz * Math.pow(2, (effectiveCents - A4_ABS_CENTS) / CENTS_PER_OCTAVE);
}

export function frequencyToCents(hz, { a4Hz = DEFAULT_A4_HZ, microOffsetCents = 0 } = {}) {
  if (!Number.isFinite(hz) || hz <= 0 || !Number.isFinite(a4Hz) || a4Hz <= 0) {
    return Number.NaN;
  }
  return A4_ABS_CENTS + CENTS_PER_OCTAVE * Math.log2(hz / a4Hz) - microOffsetCents;
}

export function findNearestNode(absCents, division = PRESET_DIVISIONS['12-tet']) {
  if (!division || !Array.isArray(division.cents) || division.cents.length === 0) {
    throw new TypeError('Ungültige Teilung für findNearestNode.');
  }

  const baseOctave = Math.floor(absCents / CENTS_PER_OCTAVE);
  let best = null;

  for (let octaveOffset = -1; octaveOffset <= 1; octaveOffset += 1) {
    const octave = baseOctave + octaveOffset;
    for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
      const nodeCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
      const deltaCents = absCents - nodeCents;
      if (best === null || Math.abs(deltaCents) < Math.abs(best.deltaCents)) {
        best = {
          nodeCents,
          octave,
          stepIndex,
          label: division.labels?.[stepIndex] ?? `${stepIndex}`,
          deltaCents,
        };
      }
    }
  }

  return best;
}

export function applySnap(absCents, division = PRESET_DIVISIONS['12-tet'], { enabled = true, radiusCents = 35 } = {}) {
  const nearest = findNearestNode(absCents, division);
  const clampedRadius = Math.max(0, Number(radiusCents) || 0);
  const snapped = Boolean(enabled) && Math.abs(nearest.deltaCents) <= clampedRadius;

  return {
    snapped,
    outputCents: snapped ? nearest.nodeCents : absCents,
    rawCents: absCents,
    nearest,
  };
}

export function centsToSpiralAngle(absCents, { turnsPerOctave = 1, startAngleRad = -Math.PI / 2 } = {}) {
  const octaves = absCents / CENTS_PER_OCTAVE;
  return startAngleRad + octaves * turnsPerOctave * (Math.PI * 2);
}

export function spiralAngleToCents(unwrappedAngleRad, { turnsPerOctave = 1, startAngleRad = -Math.PI / 2 } = {}) {
  const turns = (unwrappedAngleRad - startAngleRad) / (Math.PI * 2);
  return (turns / turnsPerOctave) * CENTS_PER_OCTAVE;
}

export function formatCentsAsNote(absCents) {
  if (!Number.isFinite(absCents)) {
    return '—';
  }
  const nearestSemitone = Math.round(absCents / 100);
  const delta = absCents - nearestSemitone * 100;
  const octave = Math.floor(nearestSemitone / 12);
  const noteIdx = ((nearestSemitone % 12) + 12) % 12;
  const base = `${NOTE_NAMES_12[noteIdx]}${octave}`;
  if (Math.abs(delta) < 1) {
    return base;
  }
  return `${base}${delta > 0 ? '+' : ''}${Math.round(delta)}¢`;
}

export function buildOvertoneNodes({
  rootCents = 2400,
  count = 16,
  minCents = 2400,
  maxCents = 7200,
} = {}) {
  const safeCount = Math.max(1, Math.min(64, Math.round(Number(count) || 16)));
  const safeRoot = Number.isFinite(rootCents) ? rootCents : 2400;
  const safeMin = Number.isFinite(minCents) ? minCents : safeRoot;
  const safeMax = Number.isFinite(maxCents) ? maxCents : safeRoot + 4800;

  const nodes = [];
  for (let partial = 1; partial <= safeCount; partial += 1) {
    const absCents = safeRoot + CENTS_PER_OCTAVE * Math.log2(partial);
    if (absCents < safeMin - 1e-6 || absCents > safeMax + 1e-6) {
      continue;
    }
    const octave = Math.floor(absCents / CENTS_PER_OCTAVE);
    const intensity = Math.pow(1 / partial, 0.38);
    nodes.push({
      partial,
      absCents,
      nodeCents: absCents,
      octave,
      stepIndex: partial - 1,
      label: String(partial),
      isRoot: partial === 1,
      intensity,
    });
  }
  return nodes;
}

export function findNearestOvertoneNode(absCents, overtoneNodes = []) {
  if (!Array.isArray(overtoneNodes) || overtoneNodes.length === 0) {
    return findNearestNode(absCents, PRESET_DIVISIONS['12-tet']);
  }

  let best = null;
  for (const node of overtoneNodes) {
    const deltaCents = absCents - node.absCents;
    if (best === null || Math.abs(deltaCents) < Math.abs(best.deltaCents)) {
      best = {
        nodeCents: node.absCents,
        octave: node.octave,
        stepIndex: node.stepIndex,
        partial: node.partial,
        label: `#${node.partial}`,
        deltaCents,
      };
    }
  }
  return best;
}

export function applyOvertoneSnap(absCents, overtoneNodes, { enabled = true, radiusCents = 35 } = {}) {
  const nearest = findNearestOvertoneNode(absCents, overtoneNodes);
  const clampedRadius = Math.max(0, Number(radiusCents) || 0);
  const snapped = Boolean(enabled) && Math.abs(nearest.deltaCents) <= clampedRadius;

  return {
    snapped,
    outputCents: snapped ? nearest.nodeCents : absCents,
    rawCents: absCents,
    nearest,
  };
}
