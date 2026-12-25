import { CENTS_PER_OCTAVE, centsToSpiralAngle } from '../core/tuning.js';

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
  turnsPerOctave = 1,
  startAngleRad = DEFAULT_START_ANGLE,
}) {
  const safeWidth = Math.max(120, Number(width) || 400);
  const safeHeight = Math.max(120, Number(height) || 400);
  const safeMinOctave = Number.isFinite(minOctave) ? minOctave : 2;
  const safeMaxOctave = Number.isFinite(maxOctave) ? Math.max(safeMinOctave + 1, maxOctave) : safeMinOctave + 4;
  const safeTurnsPerOctave = clamp(Number(turnsPerOctave) || 1, 0.25, 4);

  const cx = safeWidth / 2;
  const cy = safeHeight / 2;
  const maxRadius = Math.max(40, Math.min(safeWidth, safeHeight) * 0.43);
  const minRadius = maxRadius * 0.22;
  const octaveSpan = Math.max(1, safeMaxOctave - safeMinOctave);
  const totalTurns = octaveSpan * safeTurnsPerOctave;
  const turnSpacing = (maxRadius - minRadius) / totalTurns;

  return {
    width: safeWidth,
    height: safeHeight,
    cx,
    cy,
    minRadius,
    maxRadius,
    minOctave: safeMinOctave,
    maxOctave: safeMaxOctave,
    octaveSpan,
    turnsPerOctave: safeTurnsPerOctave,
    totalTurns,
    turnSpacing,
    startAngleRad,
  };
}

export function centsToSpiralPoint(absCents, layout) {
  const relativeOctaves = absCents / CENTS_PER_OCTAVE - layout.minOctave;
  const turnProgress = relativeOctaves * layout.turnsPerOctave;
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

export function pointToSpiralHit(x, y, layout) {
  const dx = x - layout.cx;
  const dy = y - layout.cy;
  const dist = Math.hypot(dx, dy);
  const rawAngle = Math.atan2(dy, dx);
  const rawAngleFromStart = ((rawAngle - layout.startAngleRad) % TWO_PI + TWO_PI) % TWO_PI;
  const angleFromStart = TWO_PI - rawAngleFromStart < 1e-9 ? 0 : rawAngleFromStart;
  const fractionalTurn = angleFromStart / TWO_PI;

  const continuousTurn = (dist - layout.minRadius) / layout.turnSpacing - fractionalTurn;
  const maxTurnIndex = Math.max(0, Math.ceil(layout.totalTurns));
  const turnIndex = clamp(Math.round(continuousTurn), 0, maxTurnIndex);
  const exactTurns = clamp(turnIndex + fractionalTurn, 0, layout.totalTurns);
  const rawCents = (layout.minOctave + exactTurns / layout.turnsPerOctave) * CENTS_PER_OCTAVE;

  const radialSpan = Math.max(1, layout.maxRadius - layout.minRadius);
  const radialNorm = clamp((dist - layout.minRadius) / radialSpan, 0, 1);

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
  const minCents = layout.minOctave * CENTS_PER_OCTAVE;
  const maxCents = layout.maxOctave * CENTS_PER_OCTAVE;
  return clamp(prevRawCents + deltaCents, minCents, maxCents);
}

export function buildSpiralNodes(division, layout) {
  const nodes = [];
  if (!division || !Array.isArray(division.cents) || division.cents.length === 0) {
    return nodes;
  }

  const startOctave = Math.floor(layout.minOctave);
  const endOctave = Math.ceil(layout.maxOctave);

  for (let octave = startOctave; octave <= endOctave; octave += 1) {
    for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
      const absCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
      if (absCents < layout.minOctave * CENTS_PER_OCTAVE - 1e-6) {
        continue;
      }
      if (absCents > layout.maxOctave * CENTS_PER_OCTAVE + 1e-6) {
        continue;
      }

      const pt = centsToSpiralPoint(absCents, layout);
      nodes.push({
        absCents,
        octave,
        stepIndex,
        label: division.labels?.[stepIndex] ?? `${stepIndex}`,
        isRoot: stepIndex === 0,
        x: pt.x,
        y: pt.y,
        radius: pt.radius,
        angle: pt.angle,
      });
    }
  }

  return nodes;
}
