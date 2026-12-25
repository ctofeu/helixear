import {
  CENTS_PER_OCTAVE,
  buildOvertoneNodes,
  centsToSpiralAngle,
} from '../core/tuning.js';

const TWO_PI = Math.PI * 2;
const DEFAULT_START_ANGLE = -Math.PI / 2;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function normalizeAngleDelta(deltaRad) {
  let d = deltaRad;
  while (d > Math.PI) {
    d -= TWO_PI;
  }
  while (d <= -Math.PI) {
    d += TWO_PI;
  }
  return d;
}

export function computeSpiralLayout({
  width,
  height,
  minOctave = 2,
  maxOctave = 6,
  minCents = undefined,
  maxCents = undefined,
  turnsPerOctave = 1,
  startAngleRad = DEFAULT_START_ANGLE,
}) {
  const safeWidth = Math.max(120, Number(width) || 400);
  const safeHeight = Math.max(120, Number(height) || 400);
  const safeTurnsPerOctave = clamp(Number(turnsPerOctave) || 1, 0.25, 4);

  const resolvedMinCents = Number.isFinite(minCents)
    ? minCents
    : (Number.isFinite(minOctave) ? minOctave : 2) * CENTS_PER_OCTAVE;
  const fallbackMaxCents = (Number.isFinite(maxOctave) ? maxOctave : 6) * CENTS_PER_OCTAVE;
  const rawMaxCents = Number.isFinite(maxCents) ? maxCents : fallbackMaxCents;
  const resolvedMaxCents = Math.max(resolvedMinCents + 600, rawMaxCents);

  const minTurnOffset = (resolvedMinCents / CENTS_PER_OCTAVE) * safeTurnsPerOctave;
  const maxTurnOffset = (resolvedMaxCents / CENTS_PER_OCTAVE) * safeTurnsPerOctave;
  const totalTurns = Math.max(0.25, maxTurnOffset - minTurnOffset);

  const cx = safeWidth / 2;
  const cy = safeHeight / 2;
  const maxRadius = Math.max(40, Math.min(safeWidth, safeHeight) * 0.43);
  const minRadius = maxRadius * 0.22;
  const turnSpacing = (maxRadius - minRadius) / totalTurns;

  return {
    width: safeWidth,
    height: safeHeight,
    cx,
    cy,
    minRadius,
    maxRadius,
    minOctave: resolvedMinCents / CENTS_PER_OCTAVE,
    maxOctave: resolvedMaxCents / CENTS_PER_OCTAVE,
    minCents: resolvedMinCents,
    maxCents: resolvedMaxCents,
    minTurnOffset,
    maxTurnOffset,
    octaveSpan: (resolvedMaxCents - resolvedMinCents) / CENTS_PER_OCTAVE,
    turnsPerOctave: safeTurnsPerOctave,
    totalTurns,
    turnSpacing,
    startAngleRad,
  };
}

export function centsToSpiralPoint(absCents, layout) {
  const turnProgress = ((absCents - layout.minCents) / CENTS_PER_OCTAVE) * layout.turnsPerOctave;
  const radius = layout.minRadius + turnProgress * layout.turnSpacing;
  const angle = centsToSpiralAngle(absCents, {
    turnsPerOctave: layout.turnsPerOctave,
    startAngleRad: layout.startAngleRad,
  });

  return {
    x: layout.cx + Math.cos(angle) * radius,
    y: layout.cy + Math.sin(angle) * radius,
    radius,
    angle,
    inRange: turnProgress >= -1e-6 && turnProgress <= layout.totalTurns + 1e-6,
  };
}

export function computeLaneRadialNorm(dist, referenceCents, layout) {
  const centerRadius = centsToSpiralPoint(referenceCents, layout).radius;
  const halfLane = Math.max(8, layout.turnSpacing * 0.5);
  return clamp((dist - (centerRadius - halfLane)) / (halfLane * 2), 0, 1);
}

export function pointToSpiralHit(x, y, layout) {
  const dx = x - layout.cx;
  const dy = y - layout.cy;
  const dist = Math.hypot(dx, dy);
  const rawAngle = Math.atan2(dy, dx);
  const rawAngleFromStart = ((rawAngle - layout.startAngleRad) % TWO_PI + TWO_PI) % TWO_PI;
  const angleFromStart = TWO_PI - rawAngleFromStart < 1e-9 ? 0 : rawAngleFromStart;
  const fractionalTurn = angleFromStart / TWO_PI;

  const minValidK = Math.ceil(layout.minTurnOffset - fractionalTurn - 1e-9);
  const maxValidK = Math.floor(layout.maxTurnOffset - fractionalTurn + 1e-9);

  let turnIndex;
  let exactAbsTurn;
  if (minValidK <= maxValidK) {
    const continuousTurn = (dist - layout.minRadius) / layout.turnSpacing + layout.minTurnOffset - fractionalTurn;
    turnIndex = clamp(Math.round(continuousTurn), minValidK, maxValidK);
    exactAbsTurn = clamp(turnIndex + fractionalTurn, layout.minTurnOffset, layout.maxTurnOffset);
  } else {
    const minPt = centsToSpiralPoint(layout.minCents, layout);
    const maxPt = centsToSpiralPoint(layout.maxCents, layout);
    const useMin = Math.hypot(x - minPt.x, y - minPt.y) <= Math.hypot(x - maxPt.x, y - maxPt.y);
    exactAbsTurn = useMin ? layout.minTurnOffset : layout.maxTurnOffset;
    turnIndex = Math.floor(exactAbsTurn);
  }
  const rawCents = (exactAbsTurn / layout.turnsPerOctave) * CENTS_PER_OCTAVE;

  // Windungs-relatives Radial-Ziel: Grenzen sind die Mittellinien bis zur nächsten Helix-Linie (±0.5 * turnSpacing)
  const radialNorm = computeLaneRadialNorm(dist, rawCents, layout);

  return {
    rawCents,
    rawAngle,
    angleFromStart,
    dist,
    radialNorm,
    turnIndex,
  };
}

export function computeDraggedCents({ prevRawAngle, nextRawAngle, prevRawCents, layout }) {
  const deltaAngle = normalizeAngleDelta(nextRawAngle - prevRawAngle);
  const deltaTurns = deltaAngle / TWO_PI;
  const deltaCents = (deltaTurns / layout.turnsPerOctave) * CENTS_PER_OCTAVE;
  return clamp(prevRawCents + deltaCents, layout.minCents, layout.maxCents);
}

export function resolvePointerSpiralCents({ x, y, hit = null, prevRawAngle, prevRawCents, layout }) {
  const directHit = hit ?? pointToSpiralHit(x, y, layout);
  const angleTrackedCents = computeDraggedCents({
    prevRawAngle,
    nextRawAngle: directHit.rawAngle,
    prevRawCents,
    layout,
  });
  const halfTurnCents = (CENTS_PER_OCTAVE / layout.turnsPerOctave) * 0.5;
  if (Math.abs(angleTrackedCents - directHit.rawCents) < halfTurnCents) {
    return directHit.rawCents;
  }

  const anglePt = centsToSpiralPoint(angleTrackedCents, layout);
  const directPt = centsToSpiralPoint(directHit.rawCents, layout);
  const distToAngle = Math.hypot(x - anglePt.x, y - anglePt.y);
  const distToDirect = Math.hypot(x - directPt.x, y - directPt.y);
  const hysteresis = Math.min(18, layout.turnSpacing * 0.14);
  return distToAngle <= distToDirect + hysteresis ? angleTrackedCents : directHit.rawCents;
}

export function buildSpiralNodes(division, layout, overtoneConfig = null) {
  if (overtoneConfig?.enabled) {
    const partials = buildOvertoneNodes({
      rootCents: overtoneConfig.rootCents,
      minPartial: overtoneConfig.minPartial ?? 1,
      maxPartial: overtoneConfig.maxPartial ?? overtoneConfig.count ?? 16,
      minCents: layout.minCents,
      maxCents: layout.maxCents,
    });
    return partials.map((entry) => {
      const pt = centsToSpiralPoint(entry.absCents, layout);
      return {
        ...entry,
        x: pt.x,
        y: pt.y,
        radius: pt.radius,
        angle: pt.angle,
      };
    });
  }

  const nodes = [];
  if (!division || !Array.isArray(division.cents) || division.cents.length === 0) {
    return nodes;
  }

  const startOctave = Math.floor(layout.minCents / CENTS_PER_OCTAVE) - 1;
  const endOctave = Math.ceil(layout.maxCents / CENTS_PER_OCTAVE) + 1;

  for (let octave = startOctave; octave <= endOctave; octave += 1) {
    for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
      const absCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
      if (absCents < layout.minCents - 1e-6 || absCents > layout.maxCents + 1e-6) {
        continue;
      }

      const pt = centsToSpiralPoint(absCents, layout);
      nodes.push({
        absCents,
        octave,
        stepIndex,
        label: division.labels?.[stepIndex] ?? `${stepIndex}`,
        isRoot: stepIndex === 0,
        intensity: 1,
        x: pt.x,
        y: pt.y,
        radius: pt.radius,
        angle: pt.angle,
      });
    }
  }

  return nodes;
}
