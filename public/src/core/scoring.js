import { CENTS_PER_OCTAVE } from './tuning.js';

export const DEFAULT_NEUTRALITY_CENTS = 100;

export function computeCentError(actualCents, targetCents, { octaveEquivalent = false } = {}) {
  const rawDiff = actualCents - targetCents;
  if (!octaveEquivalent) {
    return rawDiff;
  }

  let wrapped = ((rawDiff + CENTS_PER_OCTAVE / 2) % CENTS_PER_OCTAVE + CENTS_PER_OCTAVE) % CENTS_PER_OCTAVE - CENTS_PER_OCTAVE / 2;
  if (wrapped <= -CENTS_PER_OCTAVE / 2) {
    wrapped += CENTS_PER_OCTAVE;
  }
  return wrapped;
}

export function scoreCentDeviation(absErrorCents, neutralityCents = DEFAULT_NEUTRALITY_CENTS) {
  if (!Number.isFinite(neutralityCents) || neutralityCents <= 0) {
    throw new RangeError(`neutralityCents muss > 0 sein (erhalten: ${neutralityCents}).`);
  }
  if (!Number.isFinite(absErrorCents)) {
    return -1;
  }

  const raw = 1 - Math.abs(absErrorCents) / neutralityCents;
  return Math.max(-1, raw);
}

export function evaluateNoteAnswer({
  actualCents,
  targetCents,
  neutralityCents = DEFAULT_NEUTRALITY_CENTS,
  octaveEquivalent = false,
}) {
  const signedErrorCents = computeCentError(actualCents, targetCents, { octaveEquivalent });
  const absErrorCents = Math.abs(signedErrorCents);
  const score = scoreCentDeviation(absErrorCents, neutralityCents);

  return {
    signedErrorCents,
    absErrorCents,
    score,
    isHit: score > 0,
    isNeutralOrBetter: score >= 0,
  };
}

function matchOptimalPairs(targets, actuals, { octaveEquivalent }) {
  const tCount = targets.length;
  const aCount = actuals.length;
  const pairCount = Math.min(tCount, aCount);

  if (pairCount === 0) {
    return [];
  }

  // Exaktes Backtracking für kleine Akkorde (<= 6 auf der größeren Seite)
  if (Math.max(tCount, aCount) <= 6) {
    const swap = tCount > aCount;
    const outer = swap ? actuals : targets;
    const inner = swap ? targets : actuals;

    const usedInner = new Array(inner.length).fill(false);
    const current = [];
    let bestTotalError = Number.POSITIVE_INFINITY;
    let bestPairs = [];

    function backtrack(outerIdx, runningError) {
      if (runningError >= bestTotalError) {
        return;
      }
      if (outerIdx === outer.length) {
        bestTotalError = runningError;
        bestPairs = current.slice();
        return;
      }

      for (let innerIdx = 0; innerIdx < inner.length; innerIdx += 1) {
        if (usedInner[innerIdx]) {
          continue;
        }
        usedInner[innerIdx] = true;
        const targetIndex = swap ? innerIdx : outerIdx;
        const actualIndex = swap ? outerIdx : innerIdx;
        const signedErrorCents = computeCentError(actuals[actualIndex], targets[targetIndex], { octaveEquivalent });
        const absErrorCents = Math.abs(signedErrorCents);
        current.push({ targetIndex, actualIndex, signedErrorCents, absErrorCents });
        backtrack(outerIdx + 1, runningError + absErrorCents);
        current.pop();
        usedInner[innerIdx] = false;
      }
    }

    backtrack(0, 0);
    return bestPairs.sort((a, b) => a.targetIndex - b.targetIndex);
  }

  // Greedy-Fallback für sehr große Akkorde
  const candidates = [];
  for (let targetIndex = 0; targetIndex < tCount; targetIndex += 1) {
    for (let actualIndex = 0; actualIndex < aCount; actualIndex += 1) {
      const signedErrorCents = computeCentError(actuals[actualIndex], targets[targetIndex], { octaveEquivalent });
      candidates.push({
        targetIndex,
        actualIndex,
        signedErrorCents,
        absErrorCents: Math.abs(signedErrorCents),
      });
    }
  }

  candidates.sort((a, b) => a.absErrorCents - b.absErrorCents);
  const usedTargets = new Set();
  const usedActuals = new Set();
  const matches = [];

  for (const candidate of candidates) {
    if (matches.length >= pairCount) {
      break;
    }
    if (usedTargets.has(candidate.targetIndex) || usedActuals.has(candidate.actualIndex)) {
      continue;
    }
    usedTargets.add(candidate.targetIndex);
    usedActuals.add(candidate.actualIndex);
    matches.push(candidate);
  }

  return matches.sort((a, b) => a.targetIndex - b.targetIndex);
}

export function evaluateChordAnswer({
  actualCentsList,
  targetCentsList,
  neutralityCents = DEFAULT_NEUTRALITY_CENTS,
  octaveEquivalent = false,
}) {
  if (!Number.isFinite(neutralityCents) || neutralityCents <= 0) {
    throw new RangeError(`neutralityCents muss > 0 sein (erhalten: ${neutralityCents}).`);
  }

  const targets = Array.isArray(targetCentsList) ? targetCentsList : [];
  const actuals = Array.isArray(actualCentsList) ? actualCentsList : [];

  if (targets.length === 0) {
    return {
      score: actuals.length === 0 ? 1 : -1,
      matches: [],
      missingTargets: [],
      extraCount: actuals.length,
      isHit: actuals.length === 0,
    };
  }

  const rawMatches = matchOptimalPairs(targets, actuals, { octaveEquivalent });
  const matchedTargets = new Set();
  let scoreSum = 0;

  const matches = rawMatches.map((pair) => {
    matchedTargets.add(pair.targetIndex);
    const pairScore = scoreCentDeviation(pair.absErrorCents, neutralityCents);
    scoreSum += pairScore;
    return {
      targetIndex: pair.targetIndex,
      actualIndex: pair.actualIndex,
      targetCents: targets[pair.targetIndex],
      actualCents: actuals[pair.actualIndex],
      signedErrorCents: pair.signedErrorCents,
      absErrorCents: pair.absErrorCents,
      score: pairScore,
    };
  });

  const missingTargets = [];
  for (let i = 0; i < targets.length; i += 1) {
    if (!matchedTargets.has(i)) {
      missingTargets.push(targets[i]);
      scoreSum += -1;
    }
  }

  const extraCount = Math.max(0, actuals.length - rawMatches.length);
  scoreSum += extraCount * -1;

  const denom = Math.max(targets.length, actuals.length);
  const score = Math.max(-1, scoreSum / denom);

  return {
    score,
    matches,
    missingTargets,
    extraCount,
    isHit: score > 0 && missingTargets.length === 0 && extraCount === 0,
  };
}
