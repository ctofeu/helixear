const MODE_LABELS = {
  absolute: 'Absolut',
  relative: 'Relativ',
  sequence: 'Sequenz',
  interval: 'Intervalle',
  chord: 'Akkorde',
};

function finalizeBucket(bucket) {
  const hitRate = bucket.count > 0 ? bucket.hits / bucket.count : 0;
  const avgScore = bucket.count > 0 ? bucket.scoreSum / bucket.count : 0;
  const avgAbsErrorCents = bucket.errCount > 0 ? bucket.errSum / bucket.errCount : null;
  return {
    key: bucket.key,
    ...(bucket.label ? { label: bucket.label } : {}),
    ...(bucket.mode ? { mode: bucket.mode } : {}),
    count: bucket.count,
    hits: bucket.hits,
    hitRate,
    avgScore,
    avgAbsErrorCents,
  };
}

export function computeTrainingBreakdown(history = []) {
  const entries = Array.isArray(history) ? history : [];
  let total = 0;
  let hits = 0;
  let scoreSum = 0;

  const modeMap = new Map();
  const itemMap = new Map();

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const score = Number(entry.score);
    if (!Number.isFinite(score)) {
      continue;
    }
    const isHit = Boolean(entry.isHit);
    const absErr = Number(entry.absErrorCents);
    const hasErr = entry.absErrorCents !== null && entry.absErrorCents !== undefined && Number.isFinite(absErr);

    total += 1;
    scoreSum += score;
    if (isHit) {
      hits += 1;
    }

    const modeKey = typeof entry.mode === 'string' && entry.mode.trim() ? entry.mode.trim() : 'training';
    let modeBucket = modeMap.get(modeKey);
    if (!modeBucket) {
      modeBucket = {
        key: modeKey,
        label: MODE_LABELS[modeKey] ?? modeKey,
        count: 0,
        hits: 0,
        scoreSum: 0,
        errSum: 0,
        errCount: 0,
      };
      modeMap.set(modeKey, modeBucket);
    }
    modeBucket.count += 1;
    modeBucket.scoreSum += score;
    if (isHit) {
      modeBucket.hits += 1;
    }
    if (hasErr) {
      modeBucket.errSum += absErr;
      modeBucket.errCount += 1;
    }

    const itemKey = typeof entry.itemKey === 'string' ? entry.itemKey.trim() : '';
    if (itemKey) {
      let itemBucket = itemMap.get(itemKey);
      if (!itemBucket) {
        itemBucket = {
          key: itemKey,
          mode: modeKey,
          count: 0,
          hits: 0,
          scoreSum: 0,
          errSum: 0,
          errCount: 0,
        };
        itemMap.set(itemKey, itemBucket);
      }
      itemBucket.count += 1;
      itemBucket.scoreSum += score;
      if (isHit) {
        itemBucket.hits += 1;
      }
      if (hasErr) {
        itemBucket.errSum += absErr;
        itemBucket.errCount += 1;
      }
    }
  }

  const byMode = [...modeMap.values()]
    .map(finalizeBucket)
    .sort((a, b) => a.avgScore - b.avgScore || b.count - a.count);

  const byItem = [...itemMap.values()]
    .map(finalizeBucket)
    .sort((a, b) => {
      if (Math.abs(a.avgScore - b.avgScore) > 1e-9) {
        return a.avgScore - b.avgScore;
      }
      const errA = a.avgAbsErrorCents ?? 0;
      const errB = b.avgAbsErrorCents ?? 0;
      return errB - errA;
    });

  return {
    total,
    hits,
    hitRate: total > 0 ? hits / total : 0,
    avgScore: total > 0 ? scoreSum / total : 0,
    byMode,
    byItem,
  };
}
