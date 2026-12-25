import { CENTS_PER_OCTAVE, PRESET_DIVISIONS } from '../core/tuning.js';

export const INTERVAL_CATALOG_12 = Object.freeze([
  { name: 'Kleine Sekunde', short: 'k2', cents: 100 },
  { name: 'Große Sekunde', short: 'g2', cents: 200 },
  { name: 'Kleine Terz', short: 'k3', cents: 300 },
  { name: 'Große Terz', short: 'g3', cents: 400 },
  { name: 'Reine Quarte', short: 'r4', cents: 500 },
  { name: 'Tritonus', short: 'TT', cents: 600 },
  { name: 'Reine Quinte', short: 'r5', cents: 700 },
  { name: 'Kleine Sexte', short: 'k6', cents: 800 },
  { name: 'Große Sexte', short: 'g6', cents: 900 },
  { name: 'Kleine Septime', short: 'k7', cents: 1000 },
  { name: 'Große Septime', short: 'g7', cents: 1100 },
  { name: 'Oktave', short: 'Okt', cents: 1200 },
]);

const COMPOUND_INTERVAL_NAMES_12 = Object.freeze({
  1300: 'Kleine None',
  1400: 'Große None',
  1500: 'Kleine Dezime',
  1600: 'Große Dezime',
  1700: 'Undezime',
  1800: 'Übermäßige Undezime',
  1900: 'Duodezime',
  2400: 'Doppeloktave',
});

export function describeInterval(
  signedDeltaCents,
  division = PRESET_DIVISIONS['12-tet'],
  { simultaneous = false, overtoneNodes = null } = {},
) {
  if (!Number.isFinite(signedDeltaCents)) {
    return '—';
  }
  const absCents = Math.abs(signedDeltaCents);
  if (absCents < 1) {
    return 'Prime (Einklang, 0¢)';
  }

  const signStr = signedDeltaCents >= 0 ? '+' : '-';
  const roundedAbs = Math.round(absCents);
  const dirText = simultaneous ? 'gleichzeitig' : (signedDeltaCents >= 0 ? 'aufwärts' : 'abwärts');
  const isOvertones = Array.isArray(overtoneNodes) && overtoneNodes.length > 0;

  if (!isOvertones && isTwelveTet(division)) {
    const nearestHundred = Math.round(absCents / 100) * 100;
    if (Math.abs(absCents - nearestHundred) <= 2) {
      let name = INTERVAL_CATALOG_12.find((item) => item.cents === nearestHundred)?.name
        ?? COMPOUND_INTERVAL_NAMES_12[nearestHundred]
        ?? null;
      if (!name) {
        const octaves = Math.floor(nearestHundred / CENTS_PER_OCTAVE);
        const rem = nearestHundred % CENTS_PER_OCTAVE;
        if (rem === 0) {
          name = `${octaves} Oktaven`;
        } else {
          const remName = INTERVAL_CATALOG_12.find((item) => item.cents === rem)?.name ?? `${rem}¢`;
          name = `${octaves} Okt. + ${remName}`;
        }
      }
      return simultaneous
        ? `${name} (${roundedAbs}¢, gleichzeitig)`
        : `${name} ${dirText} (${signStr}${roundedAbs}¢)`;
    }
  }

  if (!isOvertones && division?.isEdo && division?.stepsPerOctave > 0) {
    const stepSize = CENTS_PER_OCTAVE / division.stepsPerOctave;
    const steps = Math.round(absCents / stepSize);
    if (Math.abs(absCents - steps * stepSize) < 2) {
      const unit = steps === 1 ? 'Stufe' : 'Stufen';
      return simultaneous
        ? `${steps} ${unit} (${roundedAbs}¢, gleichzeitig)`
        : `${steps} ${unit} (${signStr}${roundedAbs}¢, ${dirText})`;
    }
  }

  return simultaneous
    ? `${roundedAbs}¢ (gleichzeitig)`
    : `${signStr}${roundedAbs}¢ (${dirText})`;
}

export const CHORD_CATALOG_12 = Object.freeze([
  { name: 'Dur-Dreiklang', short: 'Dur', deltas: [0, 400, 700] },
  { name: 'Moll-Dreiklang', short: 'Moll', deltas: [0, 300, 700] },
  { name: 'Verminderter Dreiklang', short: 'Verm', deltas: [0, 300, 600] },
  { name: 'Übermäßiger Dreiklang', short: 'Überm', deltas: [0, 400, 800] },
  { name: 'Sus4-Akkord', short: 'Sus4', deltas: [0, 500, 700] },
  { name: 'Maj7-Akkord', short: 'Maj7', deltas: [0, 400, 700, 1100] },
  { name: 'Min7-Akkord', short: 'Min7', deltas: [0, 300, 700, 1000] },
  { name: 'Dom7-Akkord', short: 'Dom7', deltas: [0, 400, 700, 1000] },
]);

export function invertChordDeltas(deltas, inversionIndex = 0) {
  if (!Array.isArray(deltas) || deltas.length === 0) {
    return [];
  }
  const len = deltas.length;
  const inv = ((Math.round(Number(inversionIndex) || 0) % len) + len) % len;
  if (inv === 0) {
    const base = deltas[0];
    return deltas.map((d) => d - base);
  }
  const rotated = deltas.map((d, idx) => (idx < inv ? d + CENTS_PER_OCTAVE : d)).sort((a, b) => a - b);
  const base = rotated[0];
  return rotated.map((d) => d - base);
}

export function intervalShortKey(signedDeltaCents, division = PRESET_DIVISIONS['12-tet'], overtoneNodes = null) {
  if (!Number.isFinite(signedDeltaCents)) {
    return '';
  }
  const absCents = Math.abs(signedDeltaCents);
  if (absCents < 1) {
    return 'Prime';
  }
  const isOvertones = Array.isArray(overtoneNodes) && overtoneNodes.length > 0;
  if (!isOvertones && isTwelveTet(division)) {
    const nearestHundred = Math.round(absCents / 100) * 100;
    if (Math.abs(absCents - nearestHundred) <= 2) {
      const base = INTERVAL_CATALOG_12.find((item) => item.cents === nearestHundred)?.name
        ?? COMPOUND_INTERVAL_NAMES_12[nearestHundred];
      if (base) {
        return base;
      }
      const octaves = Math.floor(nearestHundred / CENTS_PER_OCTAVE);
      const rem = nearestHundred % CENTS_PER_OCTAVE;
      if (rem === 0) {
        return `${octaves} Oktaven`;
      }
      const remName = INTERVAL_CATALOG_12.find((item) => item.cents === rem)?.name ?? `${rem}¢`;
      return `${octaves} Okt. + ${remName}`;
    }
  }
  if (!isOvertones && division?.isEdo && division?.stepsPerOctave > 0) {
    const stepSize = CENTS_PER_OCTAVE / division.stepsPerOctave;
    const steps = Math.round(absCents / stepSize);
    if (Math.abs(absCents - steps * stepSize) < 2) {
      return `${steps} ${steps === 1 ? 'Stufe' : 'Stufen'}`;
    }
  }
  return `~${Math.round(absCents)}¢`;
}

function pickIndex(length, rng) {
  const r = Math.min(0.9999999, Math.max(0, Number(rng()) || 0));
  return Math.floor(r * length);
}

function pickRandom(items, rng) {
  return items[pickIndex(items.length, rng)];
}

export function buildScalePool(division = PRESET_DIVISIONS['12-tet'], minOctaveOrOptions = 3, maxOctave = 5) {
  if (minOctaveOrOptions && typeof minOctaveOrOptions === 'object') {
    const { minCents, maxCents, overtoneNodes } = minOctaveOrOptions;
    const hasMin = Number.isFinite(minCents);
    const hasMax = Number.isFinite(maxCents);
    const loCents = hasMin ? minCents : 3 * CENTS_PER_OCTAVE;
    const hiCents = hasMax ? maxCents : 5 * CENTS_PER_OCTAVE;

    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      return overtoneNodes
        .filter((node) => (!hasMin || node.absCents >= loCents - 1e-6) && (!hasMax || node.absCents <= hiCents + 1e-6))
        .map((node) => ({
          absCents: node.absCents,
          octave: node.octave,
          stepIndex: node.stepIndex,
          label: `#${node.partial}`,
          partial: node.partial,
        }));
    }

    const startOctave = Math.floor(loCents / CENTS_PER_OCTAVE) - 1;
    const endOctave = Math.ceil(hiCents / CENTS_PER_OCTAVE) + 1;
    const pool = [];
    for (let octave = startOctave; octave <= endOctave; octave += 1) {
      for (let stepIndex = 0; stepIndex < division.cents.length; stepIndex += 1) {
        const absCents = octave * CENTS_PER_OCTAVE + division.cents[stepIndex];
        if (absCents < loCents - 1e-6 || absCents > hiCents + 1e-6) {
          continue;
        }
        pool.push({
          absCents,
          octave,
          stepIndex,
          label: division.labels?.[stepIndex] ?? `${stepIndex}`,
        });
      }
    }
    return pool;
  }

  const lo = Math.min(minOctaveOrOptions, maxOctave);
  const hi = Math.max(minOctaveOrOptions, maxOctave);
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
  if (entry.partial !== undefined) {
    return entry.label;
  }
  return `${entry.label}${entry.octave}`;
}

export function filterIntervalPairs(pool, {
  division = PRESET_DIVISIONS['12-tet'],
  intervalDirection = 'both',
  minIntervalCents = 0,
  maxIntervalCents = 3600,
  allowedIntervalCents = [],
  simultaneous = false,
  overtoneNodes = null,
} = {}) {
  const isOvertones = Array.isArray(overtoneNodes) && overtoneNodes.length > 0;
  const allowList = (!isOvertones && isTwelveTet(division) && Array.isArray(allowedIntervalCents))
    ? allowedIntervalCents
    : [];
  const allowPrime = minIntervalCents === 0 && (allowList.length === 0 || allowList.includes(0));
  const pairs = [];

  for (let i = 0; i < pool.length; i += 1) {
    const root = pool[i];
    for (let j = 0; j < pool.length; j += 1) {
      const target = pool[j];
      const delta = target.absCents - root.absCents;
      const absDelta = Math.abs(delta);
      if (absDelta < 1e-6 && !allowPrime) {
        continue;
      }
      if (simultaneous) {
        if (delta < -1e-6) {
          continue;
        }
      } else if (intervalDirection === 'up' && delta <= 1e-6 && !allowPrime) {
        continue;
      } else if (intervalDirection === 'down' && delta >= -1e-6 && !allowPrime) {
        continue;
      }
      if (absDelta < minIntervalCents - 1e-6 || absDelta > maxIntervalCents + 1e-6) {
        continue;
      }
      if (allowList.length > 0 && !allowList.some((c) => Math.abs(absDelta - c) <= 2)) {
        continue;
      }
      pairs.push({ root, target, delta, absDelta });
    }
  }

  return pairs;
}

export function pickNextSequenceTarget({
  pool,
  baseCents,
  division = PRESET_DIVISIONS['12-tet'],
  intervalDirection = 'both',
  minIntervalCents = 100,
  maxIntervalCents = 1200,
  allowedIntervalCents = [],
  overtoneNodes = null,
  rng = Math.random,
}) {
  const distinct = pool.filter((entry) => Math.abs(entry.absCents - baseCents) > 1e-6);
  const source = distinct.length > 0 ? distinct : pool;
  const isOvertones = Array.isArray(overtoneNodes) && overtoneNodes.length > 0;
  const allowList = (!isOvertones && isTwelveTet(division) && Array.isArray(allowedIntervalCents))
    ? allowedIntervalCents
    : [];

  let filtered = source.filter((entry) => {
    const delta = entry.absCents - baseCents;
    const absDelta = Math.abs(delta);
    if (intervalDirection === 'up' && delta <= 1e-6) {
      return false;
    }
    if (intervalDirection === 'down' && delta >= -1e-6) {
      return false;
    }
    if (absDelta < minIntervalCents - 1e-6 || absDelta > maxIntervalCents + 1e-6) {
      return false;
    }
    if (allowList.length > 0 && !allowList.some((c) => Math.abs(absDelta - c) <= 2)) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    filtered = source;
  }

  const chosen = pickRandom(filtered, rng);
  return {
    targetCents: chosen.absCents,
    detail: describeInterval(chosen.absCents - baseCents, division, { overtoneNodes }),
    itemKey: intervalShortKey(chosen.absCents - baseCents, division, overtoneNodes),
  };
}

export function generateTask({
  mode,
  division = PRESET_DIVISIONS['12-tet'],
  minOctave = 3,
  maxOctave = 5,
  minCents = undefined,
  maxCents = undefined,
  overtoneNodes = null,
  absoluteMinCents = null,
  absoluteMaxCents = null,
  intervalDirection = 'both',
  minIntervalCents = 100,
  maxIntervalCents = 1200,
  allowedIntervalCents = [],
  intervalPlayback = 'sequential',
  chordPlayback = 'simultaneous',
  allowedChordNames = [],
  chordAllowInversions = false,
  sequenceInfinite = false,
  sequenceLength = 4,
  rng = Math.random,
}) {
  const hasExplicitRange = Number.isFinite(minCents) && Number.isFinite(maxCents);
  const pool = (hasExplicitRange || (Array.isArray(overtoneNodes) && overtoneNodes.length > 0))
    ? buildScalePool(division, {
      minCents: hasExplicitRange ? minCents : minOctave * CENTS_PER_OCTAVE,
      maxCents: hasExplicitRange ? maxCents : maxOctave * CENTS_PER_OCTAVE,
      overtoneNodes,
    })
    : buildScalePool(division, minOctave, maxOctave);

  if (pool.length === 0) {
    throw new Error('Tonraum-Pool ist leer.');
  }

  const isOvertones = Array.isArray(overtoneNodes) && overtoneNodes.length > 0;

  if (mode === 'absolute') {
    const absLo = Number.isFinite(absoluteMinCents) ? absoluteMinCents : Number.NEGATIVE_INFINITY;
    const absHi = Number.isFinite(absoluteMaxCents) ? absoluteMaxCents : Number.POSITIVE_INFINITY;
    const narrowed = pool.filter((entry) => entry.absCents >= absLo - 1e-6 && entry.absCents <= absHi + 1e-6);
    const targetPool = narrowed.length > 0 ? narrowed : pool;
    const target = pickRandom(targetPool, rng);
    return {
      mode,
      label: `Absolut: finde ${noteLabelForPoolEntry(target)}`,
      detail: noteLabelForPoolEntry(target),
      itemKey: noteLabelForPoolEntry(target),
      promptNotes: [target.absCents],
      highlightedNodes: [],
      targetCents: target.absCents,
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'relative') {
    let pairs = filterIntervalPairs(pool, {
      division,
      intervalDirection,
      minIntervalCents,
      maxIntervalCents,
      allowedIntervalCents,
      simultaneous: false,
      overtoneNodes,
    });
    if (pairs.length === 0) {
      pairs = filterIntervalPairs(pool, {
        division,
        intervalDirection: 'both',
        minIntervalCents: 1,
        maxIntervalCents: 99999,
        allowedIntervalCents: [],
        simultaneous: false,
        overtoneNodes,
      });
    }

    const picked = pairs.length > 0
      ? pickRandom(pairs, rng)
      : { root: pool[0], target: pool[0], delta: 0 };
    const { root: ref, target, delta } = picked;
    return {
      mode,
      label: `Relativ: Vorgabe ${noteLabelForPoolEntry(ref)} leuchtet auf — spiele den Folgeton`,
      detail: `${noteLabelForPoolEntry(ref)} → ${noteLabelForPoolEntry(target)}: ${describeInterval(delta, division, { overtoneNodes })}`,
      itemKey: intervalShortKey(delta, division, overtoneNodes),
      promptNotes: [ref.absCents, target.absCents],
      highlightedNodes: [ref.absCents],
      referenceCents: ref.absCents,
      targetCents: target.absCents,
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'sequence') {
    if (sequenceInfinite) {
      const base = pickRandom(pool, rng);
      const next = pickNextSequenceTarget({
        pool,
        baseCents: base.absCents,
        division,
        intervalDirection,
        minIntervalCents,
        maxIntervalCents,
        allowedIntervalCents,
        overtoneNodes,
        rng,
      });
      return {
        mode,
        infinite: true,
        label: `Endlos-Sequenz (Schritt 1): Basiston ${noteLabelForPoolEntry(base)} leuchtet — finde den nächsten Ton`,
        detail: next.detail,
        itemKey: next.itemKey,
        promptNotes: [base.absCents, next.targetCents],
        highlightedNodes: [base.absCents],
        referenceCents: base.absCents,
        targetCents: next.targetCents,
        sequenceNotes: [base.absCents, next.targetCents],
        stepIndex: 0,
        expectedVoiceCount: 1,
      };
    }

    const len = Math.max(2, Math.min(8, Math.round(sequenceLength)));
    const sequenceNotes = [];
    for (let i = 0; i < len; i += 1) {
      const prev = sequenceNotes[sequenceNotes.length - 1];
      if (prev === undefined) {
        sequenceNotes.push(pickRandom(pool, rng).absCents);
      } else {
        const next = pickNextSequenceTarget({
          pool,
          baseCents: prev,
          division,
          intervalDirection,
          minIntervalCents,
          maxIntervalCents,
          allowedIntervalCents,
          overtoneNodes,
          rng,
        });
        sequenceNotes.push(next.targetCents);
      }
    }

    return {
      mode,
      infinite: false,
      label: `Sequenz (Schritt 1/${len - 1}): Startton leuchtet auf`,
      detail: describeInterval(sequenceNotes[1] - sequenceNotes[0], division, { overtoneNodes }),
      itemKey: intervalShortKey(sequenceNotes[1] - sequenceNotes[0], division, overtoneNodes),
      promptNotes: sequenceNotes,
      highlightedNodes: [sequenceNotes[0]],
      sequenceNotes,
      stepIndex: 0,
      referenceCents: sequenceNotes[0],
      targetCents: sequenceNotes[1],
      expectedVoiceCount: 1,
    };
  }

  if (mode === 'interval') {
    const playback = intervalPlayback === 'simultaneous' ? 'simultaneous' : 'sequential';
    const isSimultaneous = playback === 'simultaneous';

    let pairs = filterIntervalPairs(pool, {
      division,
      intervalDirection,
      minIntervalCents,
      maxIntervalCents,
      allowedIntervalCents,
      simultaneous: isSimultaneous,
      overtoneNodes,
    });
    if (pairs.length === 0) {
      pairs = filterIntervalPairs(pool, {
        division,
        intervalDirection: 'both',
        minIntervalCents: 1,
        maxIntervalCents: 99999,
        allowedIntervalCents: [],
        simultaneous: isSimultaneous,
        overtoneNodes,
      });
    }

    const picked = pairs.length > 0
      ? pickRandom(pairs, rng)
      : { root: pool[0], target: pool[0], delta: 0, absDelta: 0 };

    if (!isSimultaneous) {
      const { root, target, delta } = picked;
      return {
        mode,
        isRelative: false,
        intervalPlayback: 'sequential',
        label: `Intervall (geordnet): 1. Ton ${noteLabelForPoolEntry(root)} leuchtet — spiele den 2. Ton`,
        detail: describeInterval(delta, division, { overtoneNodes }),
        itemKey: intervalShortKey(delta, division, overtoneNodes),
        promptNotes: [root.absCents, target.absCents],
        highlightedNodes: [root.absCents],
        referenceCents: root.absCents,
        rootCents: root.absCents,
        targetCents: target.absCents,
        targetDeltaCents: delta,
        expectedVoiceCount: 1,
      };
    }

    const lo = Math.min(picked.root.absCents, picked.target.absCents);
    const hi = Math.max(picked.root.absCents, picked.target.absCents);
    const absDelta = hi - lo;
    return {
      mode,
      isRelative: true,
      intervalPlayback: 'simultaneous',
      label: 'Intervall (gleichzeitig): relativ spielen (2 Finger oder Anker + 2. Ton)',
      detail: describeInterval(absDelta, division, { simultaneous: true, overtoneNodes }),
      itemKey: intervalShortKey(absDelta, division, overtoneNodes),
      promptNotes: [lo, hi],
      highlightedNodes: [],
      rootCents: lo,
      targetDeltaCents: absDelta,
      expectedVoiceCount: 2,
    };
  }

  if (mode === 'chord') {
    const playback = chordPlayback === 'arpeggio' ? 'arpeggio' : 'simultaneous';
    const isArpeggio = playback === 'arpeggio';
    const poolHasNear = (cents) => pool.some((p) => Math.abs(p.absCents - cents) <= 2);

    let chordName = 'Akkord';
    let itemKey = 'Akkord';
    let deltas = [];
    let promptNotes = [];

    if (!isOvertones && isTwelveTet(division)) {
      const allowNames = Array.isArray(allowedChordNames) && allowedChordNames.length > 0
        ? new Set(allowedChordNames)
        : null;
      const filteredCatalog = allowNames
        ? CHORD_CATALOG_12.filter((item) => allowNames.has(item.name))
        : CHORD_CATALOG_12;
      const catalogToUse = filteredCatalog.length > 0 ? filteredCatalog : CHORD_CATALOG_12;

      const collectOptions = (catalog) => {
        const opts = [];
        for (const item of catalog) {
          const invCount = chordAllowInversions ? item.deltas.length : 1;
          for (let inv = 0; inv < invCount; inv += 1) {
            const invDeltas = inv === 0 ? item.deltas.slice() : invertChordDeltas(item.deltas, inv);
            const displayName = inv === 0 ? item.name : `${item.name} (${inv}. Umkehrung)`;
            for (const entry of pool) {
              const notes = invDeltas.map((d) => entry.absCents + d);
              if (notes.every((n) => poolHasNear(n))) {
                opts.push({ name: displayName, baseName: item.name, deltas: invDeltas, notes });
              }
            }
          }
        }
        return opts;
      };

      let validOptions = collectOptions(catalogToUse);
      if (validOptions.length === 0 && catalogToUse !== CHORD_CATALOG_12) {
        validOptions = collectOptions(CHORD_CATALOG_12);
      }
      if (validOptions.length > 0) {
        const chosen = pickRandom(validOptions, rng);
        chordName = chosen.name;
        itemKey = chosen.baseName;
        deltas = chosen.deltas;
        promptNotes = chosen.notes;
      }
    } else if (!isOvertones && division?.isEdo) {
      const stepSize = CENTS_PER_OCTAVE / division.stepsPerOctave;
      const third = Math.max(1, Math.round(division.stepsPerOctave * (4 / 12)));
      const fifth = Math.max(third + 1, Math.round(division.stepsPerOctave * (7 / 12)));
      const candDeltas = [0, third * stepSize, fifth * stepSize];
      const validRoots = pool.filter((entry) => candDeltas.every((d) => poolHasNear(entry.absCents + d)));
      if (validRoots.length > 0) {
        const root = pickRandom(validRoots, rng);
        chordName = `Dreiklang (${third}/${fifth}-Stufen)`;
        itemKey = chordName;
        deltas = candDeltas;
        promptNotes = candDeltas.map((d) => root.absCents + d);
      }
    }

    // Fallback (z. B. Oberton-Modus oder sehr kleiner Helix-Bereich): Töne direkt aus dem Pool wählen
    if (promptNotes.length === 0) {
      const count = Math.min(3, pool.length);
      const picked = [];
      const used = new Set();
      while (picked.length < count && used.size < pool.length) {
        const idx = pickIndex(pool.length, rng);
        if (!used.has(idx)) {
          used.add(idx);
          picked.push(pool[idx].absCents);
        }
      }
      picked.sort((a, b) => a - b);
      promptNotes = picked;
      const base = picked[0];
      deltas = picked.map((c) => c - base);
      chordName = count === 3 ? 'Dreiklang' : `${count}-Klang`;
      itemKey = chordName;
    }

    const breakdown = deltas
      .slice(1)
      .map((d) => describeInterval(d, division, { simultaneous: true, overtoneNodes }))
      .join(', ');
    const detail = breakdown ? `${chordName} (${breakdown})` : chordName;

    if (isArpeggio) {
      const targetNotes = promptNotes.slice(1);
      return {
        mode,
        isRelative: false,
        chordPlayback: 'arpeggio',
        label: `Akkord (nacheinander): 1. Ton leuchtet — spiele die ${targetNotes.length} restlichen Töne`,
        detail,
        itemKey,
        promptNotes,
        highlightedNodes: [promptNotes[0]],
        referenceCents: promptNotes[0],
        rootCents: promptNotes[0],
        targetNotes,
        targetDeltas: deltas,
        expectedVoiceCount: Math.max(1, targetNotes.length),
      };
    }

    return {
      mode,
      isRelative: true,
      chordPlayback: 'simultaneous',
      label: `Akkord (${promptNotes.length} Töne, gleichzeitig): relativ per Multitouch oder Relativ-Klick spielen`,
      detail,
      itemKey,
      promptNotes,
      highlightedNodes: [],
      rootCents: promptNotes[0],
      targetDeltas: deltas,
      expectedVoiceCount: promptNotes.length,
    };
  }

  throw new TypeError(`Unbekannter Trainingsmodus: ${mode}`);
}
