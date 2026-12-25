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
  minPartial = 1,
  maxPartial = undefined,
  count = 16,
  minCents = Number.NEGATIVE_INFINITY,
  maxCents = Number.POSITIVE_INFINITY,
} = {}) {
  const safeMinPartial = Math.max(1, Math.min(1024, Math.round(Number(minPartial) || 1)));
  const rawMax = maxPartial !== undefined
    ? Number(maxPartial)
    : safeMinPartial + Math.max(1, Math.round(Number(count) || 16)) - 1;
  const safeMaxPartial = Math.max(safeMinPartial, Math.min(2048, Math.round(rawMax || safeMinPartial)));
  const safeRoot = Number.isFinite(rootCents) ? rootCents : 2400;
  const safeMin = Number.isFinite(minCents) ? minCents : Number.NEGATIVE_INFINITY;
  const safeMax = Number.isFinite(maxCents) ? maxCents : Number.POSITIVE_INFINITY;

  const nodes = [];
  for (let partial = safeMinPartial; partial <= safeMaxPartial; partial += 1) {
    const absCents = safeRoot + CENTS_PER_OCTAVE * Math.log2(partial);
    if (absCents < safeMin - 1e-6 || absCents > safeMax + 1e-6) {
      continue;
    }
    const octave = Math.floor(absCents / CENTS_PER_OCTAVE);
    const intensity = Math.pow(safeMinPartial / partial, 0.38);
    nodes.push({
      partial,
      absCents,
      nodeCents: absCents,
      octave,
      stepIndex: partial - safeMinPartial,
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
  let bestIndex = 0;
  for (let i = 0; i < overtoneNodes.length; i += 1) {
    const node = overtoneNodes[i];
    const deltaCents = absCents - node.absCents;
    if (best === null || Math.abs(deltaCents) < Math.abs(best.deltaCents)) {
      bestIndex = i;
      best = {
        nodeCents: node.absCents,
        octave: node.octave,
        stepIndex: node.stepIndex,
        partial: node.partial,
        index: i,
        label: `#${node.partial}`,
        deltaCents,
      };
    }
  }
  if (best) {
    best.index = bestIndex;
  }
  return best;
}

export function computeOvertoneBendBounds(index, overtoneNodes, { bendRatioUp = 0.45, bendRatioDown = 0.35 } = {}) {
  const node = overtoneNodes[index];
  if (!node) {
    return { gapUp: 0, gapDown: 0, maxBendUp: 0, maxBendDown: 0 };
  }
  const prev = index > 0 ? overtoneNodes[index - 1] : null;
  const next = index < overtoneNodes.length - 1 ? overtoneNodes[index + 1] : null;
  const gapUp = next
    ? next.absCents - node.absCents
    : CENTS_PER_OCTAVE * Math.log2((node.partial + 1) / node.partial);
  const gapDown = prev
    ? node.absCents - prev.absCents
    : (node.partial > 1 ? CENTS_PER_OCTAVE * Math.log2(node.partial / (node.partial - 1)) : gapUp);

  const ratioUp = Math.min(0.95, Math.max(0, Number(bendRatioUp) || 0));
  const ratioDown = Math.min(0.95, Math.max(0, Number(bendRatioDown) || 0));

  return {
    gapUp,
    gapDown,
    maxBendUp: gapUp * ratioUp,
    maxBendDown: gapDown * ratioDown,
  };
}

export function resolveLooseSnap({
  bentCents,
  anchorCents,
  division = PRESET_DIVISIONS['12-tet'],
  snapRadiusCents = 35,
}) {
  const nearestAnchor = findNearestNode(anchorCents, division);
  const r = Math.max(0, Number(snapRadiusCents) || 0);
  const deltaFromAnchor = bentCents - anchorCents;

  if (Math.abs(deltaFromAnchor) < 1e-9) {
    return {
      snapped: true,
      snappedToNewAnchor: false,
      outputCents: anchorCents,
      rawCents: bentCents,
      anchorCents,
      nearest: { ...nearestAnchor, deltaCents: 0 },
      dualCents: null,
    };
  }

  if (r === 0) {
    return {
      snapped: false,
      snappedToNewAnchor: false,
      outputCents: bentCents,
      rawCents: bentCents,
      anchorCents,
      nearest: { ...nearestAnchor, deltaCents: deltaFromAnchor },
      dualCents: null,
    };
  }

  const dir = deltaFromAnchor > 0 ? 1 : -1;
  const centsList = division.cents;
  let nextStep = nearestAnchor.stepIndex + dir;
  let nextOctave = nearestAnchor.octave;
  if (nextStep >= centsList.length) {
    nextStep = 0;
    nextOctave += 1;
  } else if (nextStep < 0) {
    nextStep = centsList.length - 1;
    nextOctave -= 1;
  }

  const neighborCents = nextOctave * CENTS_PER_OCTAVE + centsList[nextStep];
  const neighborNode = {
    nodeCents: neighborCents,
    octave: nextOctave,
    stepIndex: nextStep,
    label: division.labels?.[nextStep] ?? `${nextStep}`,
    deltaCents: bentCents - neighborCents,
  };

  const gap = Math.abs(neighborCents - anchorCents);
  const distFromAnchor = Math.abs(deltaFromAnchor);
  const distToNeighbor = Math.abs(neighborCents - bentCents);
  const passedNeighbor = dir * (bentCents - neighborCents) > 0;

  // Schneller Sprung über den nächsten Knoten hinaus -> auf nächstgelegenen Knoten einschnappen
  if (passedNeighbor && distFromAnchor > r) {
    const target = distToNeighbor <= r ? neighborNode : findNearestNode(bentCents, division);
    return {
      snapped: true,
      snappedToNewAnchor: target.nodeCents !== anchorCents,
      outputCents: target.nodeCents,
      rawCents: bentCents,
      anchorCents: target.nodeCents,
      nearest: target,
      dualCents: null,
    };
  }

  const overlaps = r * 2 > gap;

  if (!overlaps) {
    if (distToNeighbor <= r) {
      return {
        snapped: true,
        snappedToNewAnchor: true,
        outputCents: neighborCents,
        rawCents: bentCents,
        anchorCents: neighborCents,
        nearest: neighborNode,
        dualCents: null,
      };
    }
    return {
      snapped: false,
      snappedToNewAnchor: false,
      outputCents: bentCents,
      rawCents: bentCents,
      anchorCents,
      nearest: { ...nearestAnchor, deltaCents: deltaFromAnchor },
      dualCents: null,
    };
  }

  // Überlappende Snap-Radien (r * 2 > gap)
  if (distToNeighbor > r) {
    return {
      snapped: false,
      snappedToNewAnchor: false,
      outputCents: bentCents,
      rawCents: bentCents,
      anchorCents,
      nearest: { ...nearestAnchor, deltaCents: deltaFromAnchor },
      dualCents: null,
    };
  }

  if (distFromAnchor <= r) {
    return {
      snapped: false,
      snappedToNewAnchor: false,
      outputCents: bentCents,
      rawCents: bentCents,
      anchorCents,
      nearest: { ...nearestAnchor, deltaCents: deltaFromAnchor },
      dualCents: neighborCents,
    };
  }

  return {
    snapped: true,
    snappedToNewAnchor: true,
    outputCents: neighborCents,
    rawCents: bentCents,
    anchorCents: neighborCents,
    nearest: neighborNode,
    dualCents: null,
  };
}

export function resolveOvertoneBend({
  rawCents,
  anchorIndex = null,
  overtoneNodes = [],
  bendRatioUp = 0.45,
  bendRatioDown = 0.35,
  snapEnabled = true,
}) {
  if (!Array.isArray(overtoneNodes) || overtoneNodes.length === 0) {
    return {
      snapped: false,
      snappedToNewAnchor: false,
      dualCents: null,
      outputCents: rawCents,
      rawCents,
      nearest: findNearestNode(rawCents, PRESET_DIVISIONS['12-tet']),
      anchorIndex: null,
      inBendZone: false,
    };
  }

  if (!snapEnabled) {
    const nearest = findNearestOvertoneNode(rawCents, overtoneNodes);
    return {
      snapped: false,
      snappedToNewAnchor: false,
      dualCents: null,
      outputCents: rawCents,
      rawCents,
      nearest,
      anchorIndex: null,
      inBendZone: false,
    };
  }

  // Initialer Snap: immer klar auf den nächstgelegenen Oberton einrasten
  if (anchorIndex === null || anchorIndex < 0 || anchorIndex >= overtoneNodes.length) {
    const nearest = findNearestOvertoneNode(rawCents, overtoneNodes);
    return {
      snapped: true,
      snappedToNewAnchor: false,
      dualCents: null,
      outputCents: nearest.nodeCents,
      rawCents,
      nearest,
      anchorIndex: nearest.index,
      anchorCents: nearest.nodeCents,
      inBendZone: false,
    };
  }

  const anchor = overtoneNodes[anchorIndex];
  const bounds = computeOvertoneBendBounds(anchorIndex, overtoneNodes, { bendRatioUp, bendRatioDown });
  const delta = rawCents - anchor.absCents;

  // Innerhalb der asymmetrischen Bend-Zone -> freies Benden vom Anker-Oberton aus
  if ((delta >= 0 && delta <= bounds.maxBendUp) || (delta < 0 && -delta <= bounds.maxBendDown)) {
    let dualCents = null;
    if (delta > 0 && anchorIndex < overtoneNodes.length - 1) {
      const nextBounds = computeOvertoneBendBounds(anchorIndex + 1, overtoneNodes, { bendRatioUp, bendRatioDown });
      if (bounds.gapUp - delta <= nextBounds.maxBendDown) {
        dualCents = overtoneNodes[anchorIndex + 1].absCents;
      }
    } else if (delta < 0 && anchorIndex > 0) {
      const prevBounds = computeOvertoneBendBounds(anchorIndex - 1, overtoneNodes, { bendRatioUp, bendRatioDown });
      if (bounds.gapDown - (-delta) <= prevBounds.maxBendUp) {
        dualCents = overtoneNodes[anchorIndex - 1].absCents;
      }
    }

    return {
      snapped: false,
      snappedToNewAnchor: false,
      dualCents,
      outputCents: rawCents,
      rawCents,
      nearest: {
        nodeCents: anchor.absCents,
        octave: anchor.octave,
        stepIndex: anchor.stepIndex,
        partial: anchor.partial,
        index: anchorIndex,
        label: `#${anchor.partial}`,
        deltaCents: delta,
      },
      anchorIndex,
      anchorCents: anchor.absCents,
      inBendZone: Math.abs(delta) > 0.25,
    };
  }

  // Grenze überschritten -> zweiter Snap auf den nächsten erreichten Oberton
  let nextIndex = anchorIndex;
  if (delta > 0) {
    nextIndex = Math.min(overtoneNodes.length - 1, anchorIndex + 1);
    while (nextIndex < overtoneNodes.length - 1 && rawCents > overtoneNodes[nextIndex].absCents) {
      const nextBounds = computeOvertoneBendBounds(nextIndex, overtoneNodes, { bendRatioUp, bendRatioDown });
      if (rawCents - overtoneNodes[nextIndex].absCents > nextBounds.maxBendUp) {
        nextIndex += 1;
      } else {
        break;
      }
    }
  } else {
    nextIndex = Math.max(0, anchorIndex - 1);
    while (nextIndex > 0 && rawCents < overtoneNodes[nextIndex].absCents) {
      const prevBounds = computeOvertoneBendBounds(nextIndex, overtoneNodes, { bendRatioUp, bendRatioDown });
      if (overtoneNodes[nextIndex].absCents - rawCents > prevBounds.maxBendDown) {
        nextIndex -= 1;
      } else {
        break;
      }
    }
  }

  const nextNode = overtoneNodes[nextIndex];
  return {
    snapped: true,
    snappedToNewAnchor: nextIndex !== anchorIndex,
    dualCents: null,
    outputCents: nextNode.absCents,
    rawCents,
    nearest: {
      nodeCents: nextNode.absCents,
      octave: nextNode.octave,
      stepIndex: nextNode.stepIndex,
      partial: nextNode.partial,
      index: nextIndex,
      label: `#${nextNode.partial}`,
      deltaCents: rawCents - nextNode.absCents,
    },
    anchorIndex: nextIndex,
    anchorCents: nextNode.absCents,
    inBendZone: false,
  };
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
