import {
  CENTS_PER_OCTAVE,
  buildOvertoneNodes,
  centsToSpiralAngle,
  formatCentsAsNote,
} from '../core/tuning.js';

const TWO_PI = Math.PI * 2;
const DEFAULT_START_ANGLE = -Math.PI / 2;

export const HELIX_COLORS = Object.freeze([
  '#4ecdc4',
  '#f59e0b',
  '#a78bfa',
  '#fb7185',
  '#38bdf8',
  '#34d399',
]);

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeDeg(deg) {
  const num = Number(deg);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return ((num % 360) + 360) % 360;
}

export function degToStartAngleRad(deg = 0) {
  return DEFAULT_START_ANGLE + (normalizeDeg(deg) * Math.PI) / 180;
}

export function resolveHelixConfigs(tuning = {}) {
  const baseDeg = normalizeDeg(tuning?.startAngleDeg ?? 0);
  const extras = Array.isArray(tuning?.extraHelices) ? tuning.extraHelices.slice(0, 5) : [];
  const total = 1 + extras.length;

  const configs = [
    {
      index: 0,
      id: 'h0',
      startAngleDeg: baseDeg,
      autoAngleDeg: baseDeg,
      customAngleDeg: null,
      isCustomAngle: false,
      startAngleRad: degToStartAngleRad(baseDeg),
      offsetMode: 'cents',
      offsetCents: 0,
      cumulativeOffsetCents: 0,
      color: HELIX_COLORS[0],
    },
  ];

  let cumulative = 0;
  for (let i = 0; i < extras.length; i += 1) {
    const k = i + 1;
    const item = extras[i] ?? {};
    const autoAngleDeg = normalizeDeg(baseDeg + (k * 360) / total);
    const hasCustom = item.customAngleDeg !== null && item.customAngleDeg !== undefined && item.customAngleDeg !== '';
    const customNum = hasCustom ? Number(item.customAngleDeg) : Number.NaN;
    const isCustomAngle = Number.isFinite(customNum);
    const customAngleDeg = isCustomAngle ? normalizeDeg(customNum) : null;
    const effectiveAngleDeg = isCustomAngle ? customAngleDeg : autoAngleDeg;
    const offsetCents = Number.isFinite(Number(item.offsetCents)) ? Number(item.offsetCents) : 700;
    cumulative += offsetCents;

    configs.push({
      index: k,
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `h${k}`,
      startAngleDeg: effectiveAngleDeg,
      autoAngleDeg,
      customAngleDeg,
      isCustomAngle,
      startAngleRad: degToStartAngleRad(effectiveAngleDeg),
      offsetMode: item.offsetMode === 'cents' ? 'cents' : 'interval',
      offsetCents,
      cumulativeOffsetCents: cumulative,
      color: HELIX_COLORS[k % HELIX_COLORS.length],
    });
  }

  return configs;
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
  startAngleDeg = undefined,
  pitchOffsetCents = 0,
  laneSpacing = undefined,
  helixIndex = 0,
  color = HELIX_COLORS[0],
}) {
  const safeWidth = Math.max(120, Number(width) || 400);
  const safeHeight = Math.max(120, Number(height) || 400);
  const safeTurnsPerOctave = clamp(Number(turnsPerOctave) || 1, 0.25, 4);
  const safeOffset = Number.isFinite(pitchOffsetCents) ? pitchOffsetCents : 0;
  const resolvedStartAngleRad = startAngleDeg !== undefined ? degToStartAngleRad(startAngleDeg) : startAngleRad;

  const resolvedMinCents = Number.isFinite(minCents)
    ? minCents
    : (Number.isFinite(minOctave) ? minOctave : 2) * CENTS_PER_OCTAVE;
  const fallbackMaxCents = (Number.isFinite(maxOctave) ? maxOctave : 6) * CENTS_PER_OCTAVE;
  const rawMaxCents = Number.isFinite(maxCents) ? maxCents : fallbackMaxCents;
  const resolvedMaxCents = Math.max(resolvedMinCents + 600, rawMaxCents);

  const baseMinCents = resolvedMinCents - safeOffset;
  const baseMaxCents = resolvedMaxCents - safeOffset;
  const baseMinTurnOffset = (baseMinCents / CENTS_PER_OCTAVE) * safeTurnsPerOctave;
  const baseMaxTurnOffset = (baseMaxCents / CENTS_PER_OCTAVE) * safeTurnsPerOctave;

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
    baseMinCents,
    baseMaxCents,
    baseMinTurnOffset,
    baseMaxTurnOffset,
    minTurnOffset,
    maxTurnOffset,
    octaveSpan: (resolvedMaxCents - resolvedMinCents) / CENTS_PER_OCTAVE,
    turnsPerOctave: safeTurnsPerOctave,
    totalTurns,
    turnSpacing,
    laneSpacing: Number.isFinite(laneSpacing) ? laneSpacing : turnSpacing,
    startAngleRad: resolvedStartAngleRad,
    pitchOffsetCents: safeOffset,
    helixIndex,
    color,
  };
}

export function computeMultiSpiralLayouts({
  width,
  height,
  minOctave = 2,
  maxOctave = 6,
  minCents = undefined,
  maxCents = undefined,
  turnsPerOctave = 1,
  startAngleDeg = 0,
  extraHelices = [],
}) {
  const configs = resolveHelixConfigs({ startAngleDeg, extraHelices });
  const baseLayout = computeSpiralLayout({
    width,
    height,
    minOctave,
    maxOctave,
    minCents,
    maxCents,
    turnsPerOctave,
    startAngleDeg,
  });
  const laneSpacing = baseLayout.turnSpacing / configs.length;

  return configs.map((cfg) => computeSpiralLayout({
    width,
    height,
    minCents: baseLayout.minCents + cfg.cumulativeOffsetCents,
    maxCents: baseLayout.maxCents + cfg.cumulativeOffsetCents,
    turnsPerOctave,
    startAngleRad: cfg.startAngleRad,
    pitchOffsetCents: cfg.cumulativeOffsetCents,
    laneSpacing,
    helixIndex: cfg.index,
    color: cfg.color,
  }));
}

export function centsToSpiralPoint(absCents, layout) {
  const offset = layout.pitchOffsetCents ?? 0;
  const localCents = absCents - offset;
  const turnProgress = ((absCents - layout.minCents) / CENTS_PER_OCTAVE) * layout.turnsPerOctave;
  const radius = layout.minRadius + turnProgress * layout.turnSpacing;
  const angle = centsToSpiralAngle(localCents, {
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
  const halfLane = Math.max(6, (layout.laneSpacing ?? layout.turnSpacing) * 0.5);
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

  const baseMin = layout.baseMinTurnOffset ?? layout.minTurnOffset;
  const baseMax = layout.baseMaxTurnOffset ?? layout.maxTurnOffset;
  const minValidK = Math.ceil(baseMin - fractionalTurn - 1e-9);
  const maxValidK = Math.floor(baseMax - fractionalTurn + 1e-9);

  let turnIndex;
  let exactAbsTurn;
  if (minValidK <= maxValidK) {
    const continuousTurn = (dist - layout.minRadius) / layout.turnSpacing + baseMin - fractionalTurn;
    turnIndex = clamp(Math.round(continuousTurn), minValidK, maxValidK);
    exactAbsTurn = clamp(turnIndex + fractionalTurn, baseMin, baseMax);
  } else {
    const minPt = centsToSpiralPoint(layout.minCents, layout);
    const maxPt = centsToSpiralPoint(layout.maxCents, layout);
    const useMin = Math.hypot(x - minPt.x, y - minPt.y) <= Math.hypot(x - maxPt.x, y - maxPt.y);
    exactAbsTurn = useMin ? baseMin : baseMax;
    turnIndex = Math.floor(exactAbsTurn);
  }
  const offset = layout.pitchOffsetCents ?? 0;
  const localRawCents = (exactAbsTurn / layout.turnsPerOctave) * CENTS_PER_OCTAVE;
  const rawCents = localRawCents + offset;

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

export function pointToMultiSpiralHit(x, y, layouts) {
  if (!Array.isArray(layouts) || layouts.length === 0) {
    return null;
  }
  let best = null;
  for (let i = 0; i < layouts.length; i += 1) {
    const layout = layouts[i];
    const hit = pointToSpiralHit(x, y, layout);
    const pt = centsToSpiralPoint(hit.rawCents, layout);
    const distToCurve = Math.hypot(x - pt.x, y - pt.y);
    if (!best || distToCurve < best.distToCurve) {
      best = {
        ...hit,
        helixIndex: layout.helixIndex ?? i,
        layout,
        distToCurve,
      };
    }
  }
  return best;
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
  const hysteresis = Math.min(18, (layout.laneSpacing ?? layout.turnSpacing) * 0.14);
  return distToAngle <= distToDirect + hysteresis ? angleTrackedCents : directHit.rawCents;
}

export function buildSpiralNodes(division, layout, overtoneConfig = null) {
  const offset = layout.pitchOffsetCents ?? 0;

  if (overtoneConfig?.enabled) {
    const partials = buildOvertoneNodes({
      rootCents: (overtoneConfig.rootCents ?? layout.minCents) + offset,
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

  const baseMinCents = layout.baseMinCents ?? (layout.minCents - offset);
  const baseMaxCents = layout.baseMaxCents ?? (layout.maxCents - offset);
  const startOctave = Math.floor(baseMinCents / CENTS_PER_OCTAVE) - 1;
  const endOctave = Math.ceil(baseMaxCents / CENTS_PER_OCTAVE) + 1;
  const isTwelve = division.id === '12-tet' || division.stepsPerOctave === 12;

  for (let octave = startOctave; octave <= endOctave; octave += 1) {
    for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
      const baseAbsCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
      if (baseAbsCents < baseMinCents - 1e-6 || baseAbsCents > baseMaxCents + 1e-6) {
        continue;
      }

      const absCents = baseAbsCents + offset;
      const pt = centsToSpiralPoint(absCents, layout);
      const baseLabel = division.labels?.[stepIndex] ?? `${stepIndex}`;
      const label = (Math.abs(offset) > 0.5 && isTwelve) ? formatCentsAsNote(absCents) : baseLabel;

      nodes.push({
        absCents,
        octave,
        stepIndex,
        label,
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
