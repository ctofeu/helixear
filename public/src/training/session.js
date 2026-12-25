import { PRESET_DIVISIONS } from '../core/tuning.js';
import {
  DEFAULT_NEUTRALITY_CENTS,
  evaluateChordAnswer,
  evaluateNoteAnswer,
} from '../core/scoring.js';
import { buildScalePool, describeInterval, generateTask, intervalShortKey, pickNextSequenceTarget } from './generators.js';

const TRAINING_MODES = new Set(['absolute', 'relative', 'sequence', 'interval', 'chord']);

export class TrainingSession {
  constructor(config = {}, { rng = Math.random } = {}) {
    this.rng = rng;
    this.config = {
      neutralityCents: config.neutralityCents ?? DEFAULT_NEUTRALITY_CENTS,
      octaveEquivalent: Boolean(config.octaveEquivalent),
      maxRetriesPerStep: Number.isInteger(config.maxRetriesPerStep) ? config.maxRetriesPerStep : 1,
      retryExhaustedBehavior: config.retryExhaustedBehavior ?? 'reveal',
      minOctave: config.minOctave ?? 3,
      maxOctave: config.maxOctave ?? 5,
      absoluteMinCents: config.absoluteMinCents ?? null,
      absoluteMaxCents: config.absoluteMaxCents ?? null,
      intervalDirection: config.intervalDirection ?? 'both',
      minIntervalCents: config.minIntervalCents ?? 100,
      maxIntervalCents: config.maxIntervalCents ?? 1200,
      allowedIntervalCents: Array.isArray(config.allowedIntervalCents) ? config.allowedIntervalCents.slice() : [],
      intervalPlayback: config.intervalPlayback ?? 'sequential',
      chordPlayback: config.chordPlayback ?? 'simultaneous',
      allowedChordNames: Array.isArray(config.allowedChordNames) ? config.allowedChordNames.slice() : [],
      chordAllowInversions: Boolean(config.chordAllowInversions),
      autoAdvanceOnHit: Boolean(config.autoAdvanceOnHit),
      autoAdvanceDelayMs: config.autoAdvanceDelayMs ?? 900,
      sequenceInfinite: Boolean(config.sequenceInfinite),
      sequenceLength: config.sequenceLength ?? 4,
      sequenceTempoBpm: config.sequenceTempoBpm ?? 110,
      sequenceBasePenalty: config.sequenceBasePenalty ?? 0.2,
    };

    this.helixRange = Number.isFinite(config.minCents) && Number.isFinite(config.maxCents)
      ? { minCents: config.minCents, maxCents: config.maxCents }
      : null;
    this.overtoneNodes = Array.isArray(config.overtoneNodes) ? config.overtoneNodes.slice() : null;

    this.mode = 'free';
    this.division = PRESET_DIVISIONS['12-tet'];
    this.task = null;
    this.status = 'idle'; // 'idle' | 'active' | 'solved' | 'revealed'
    this.retriesUsed = 0;
    this.stepPenalty = 0;
    this.effectiveNeutralityCents = this.config.neutralityCents;
    this.anchorCents = null;
    this.collectedChordNotes = [];
    this.revealedNodes = [];

    this.totalSteps = 0;
    this.hits = 0;
    this.totalScore = 0;
    this.streak = 0;
    this.history = [];
  }

  setHelixContext({ minCents = null, maxCents = null, overtoneNodes = null } = {}) {
    this.helixRange = Number.isFinite(minCents) && Number.isFinite(maxCents)
      ? { minCents, maxCents }
      : null;
    this.overtoneNodes = Array.isArray(overtoneNodes) ? overtoneNodes.slice() : null;
  }

  _poolOptions() {
    return {
      minCents: this.helixRange?.minCents ?? this.config.minOctave * 1200,
      maxCents: this.helixRange?.maxCents ?? this.config.maxOctave * 1200,
      overtoneNodes: this.overtoneNodes,
    };
  }

  _isTaskRelative() {
    if (!this.task) {
      return false;
    }
    if (typeof this.task.isRelative === 'boolean') {
      return this.task.isRelative;
    }
    if (this.mode === 'interval') {
      return this.task.expectedVoiceCount !== 1 && (this.task.highlightedNodes?.length ?? 0) === 0;
    }
    if (this.mode === 'chord') {
      return (this.task.highlightedNodes?.length ?? 0) === 0;
    }
    return false;
  }

  updateConfig(partial = {}) {
    this.config = { ...this.config, ...partial };
    if (this.status === 'active' && this.retriesUsed === 0) {
      this.effectiveNeutralityCents = this.config.neutralityCents;
    }
  }

  start(mode, division = this.division, configOverride = null) {
    if (configOverride) {
      this.config = { ...this.config, ...configOverride };
    }
    this.division = division;

    if (!TRAINING_MODES.has(mode)) {
      this.stop();
      return null;
    }

    this.mode = mode;
    return this.nextTask();
  }

  stop() {
    this.mode = 'free';
    this.task = null;
    this.status = 'idle';
    this.retriesUsed = 0;
    this.stepPenalty = 0;
    this.anchorCents = null;
    this.collectedChordNotes = [];
    this.revealedNodes = [];
  }

  setTaskForTesting(task, mode = task.mode, division = this.division) {
    this.mode = mode;
    this.division = division;
    this.task = structuredClone(task);
    this.status = 'active';
    this.retriesUsed = 0;
    this.stepPenalty = 0;
    this.effectiveNeutralityCents = this.config.neutralityCents;
    this.anchorCents = null;
    this.collectedChordNotes = [];
    this.revealedNodes = [];
  }

  nextTask(division = this.division) {
    if (!TRAINING_MODES.has(this.mode)) {
      return null;
    }
    this.division = division;
    this.task = generateTask({
      mode: this.mode,
      division: this.division,
      minOctave: this.config.minOctave,
      maxOctave: this.config.maxOctave,
      minCents: this.helixRange?.minCents,
      maxCents: this.helixRange?.maxCents,
      overtoneNodes: this.overtoneNodes,
      absoluteMinCents: this.config.absoluteMinCents,
      absoluteMaxCents: this.config.absoluteMaxCents,
      intervalDirection: this.config.intervalDirection,
      minIntervalCents: this.config.minIntervalCents,
      maxIntervalCents: this.config.maxIntervalCents,
      allowedIntervalCents: this.config.allowedIntervalCents,
      intervalPlayback: this.config.intervalPlayback,
      chordPlayback: this.config.chordPlayback,
      allowedChordNames: this.config.allowedChordNames,
      chordAllowInversions: this.config.chordAllowInversions,
      sequenceInfinite: this.config.sequenceInfinite,
      sequenceLength: this.config.sequenceLength,
      rng: this.rng,
    });
    this.status = 'active';
    this.retriesUsed = 0;
    this.stepPenalty = 0;
    this.effectiveNeutralityCents = this.config.neutralityCents;
    this.anchorCents = null;
    this.collectedChordNotes = [];
    this.revealedNodes = [];
    return this.getCurrentPrompt();
  }

  requestBaseToneReplay() {
    if (!this.task || this.status !== 'active' || this.mode !== 'sequence' || !this.task.infinite) {
      return {
        active: false,
        notes: [],
        penaltyApplied: 0,
        totalStepPenalty: this.stepPenalty,
        prompt: this.getCurrentPrompt(),
      };
    }

    const penalty = Math.max(0, Number(this.config.sequenceBasePenalty) || 0);
    this.stepPenalty += penalty;
    return {
      active: true,
      notes: [this.task.referenceCents, this.task.targetCents],
      penaltyApplied: penalty,
      totalStepPenalty: this.stepPenalty,
      prompt: this.getCurrentPrompt(),
    };
  }

  resetAnchor() {
    this.anchorCents = null;
    this.collectedChordNotes = [];
  }

  resetStats() {
    this.totalSteps = 0;
    this.hits = 0;
    this.totalScore = 0;
    this.streak = 0;
    this.history = [];
  }

  hydrateHistory(resultsArray = []) {
    const valid = Array.isArray(resultsArray)
      ? resultsArray.filter((item) => item && typeof item === 'object' && Number.isFinite(Number(item.score)))
      : [];

    this.history = valid.slice(-1000).map((item) => ({
      ...item,
      score: Number(item.score),
      isHit: Boolean(item.isHit),
    }));
    this.totalSteps = this.history.length;
    this.hits = 0;
    this.totalScore = 0;

    for (const entry of this.history) {
      this.totalScore += entry.score;
      if (entry.isHit) {
        this.hits += 1;
      }
    }

    let streak = 0;
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i].isHit) {
        streak += 1;
      } else {
        break;
      }
    }
    this.streak = streak;
  }

  getCurrentPrompt() {
    if (!this.task) {
      return {
        active: false,
        mode: this.mode,
        status: this.status,
        label: '',
        detail: '',
        infinite: false,
        isRelative: false,
        intervalPlayback: this.config.intervalPlayback,
        chordPlayback: this.config.chordPlayback,
        referenceCents: null,
        stepPenalty: 0,
        promptNotes: [],
        highlightedNodes: [],
        revealedNodes: [],
        anchorCents: null,
        collectedCount: 0,
        expectedVoiceCount: 0,
        stepIndex: 0,
        totalSubSteps: 0,
        retriesUsed: 0,
        maxRetriesPerStep: this.config.maxRetriesPerStep,
        effectiveNeutralityCents: this.config.neutralityCents,
      };
    }

    const totalSubSteps = this.mode === 'sequence'
      ? (this.task.infinite ? 0 : Math.max(1, this.task.sequenceNotes.length - 1))
      : 1;
    const isRelative = this._isTaskRelative();

    return {
      active: true,
      mode: this.mode,
      status: this.status,
      label: this.task.label,
      detail: this.task.detail ?? '',
      infinite: Boolean(this.task.infinite),
      isRelative,
      intervalPlayback: this.task.intervalPlayback ?? (isRelative ? 'simultaneous' : 'sequential'),
      chordPlayback: this.task.chordPlayback ?? (isRelative ? 'simultaneous' : 'arpeggio'),
      referenceCents: this.task.referenceCents ?? null,
      stepPenalty: this.stepPenalty,
      promptNotes: this.task.promptNotes.slice(),
      highlightedNodes: this.task.highlightedNodes.slice(),
      revealedNodes: this.revealedNodes.slice(),
      anchorCents: this.anchorCents,
      collectedCount: this.collectedChordNotes.length,
      targetCents: this.task.targetCents ?? null,
      targetDeltaCents: this.task.targetDeltaCents ?? null,
      targetDeltas: this.task.targetDeltas ? this.task.targetDeltas.slice() : null,
      expectedVoiceCount: this.task.expectedVoiceCount ?? 1,
      stepIndex: this.task.stepIndex ?? 0,
      totalSubSteps,
      retriesUsed: this.retriesUsed,
      maxRetriesPerStep: this.config.maxRetriesPerStep,
      effectiveNeutralityCents: this.effectiveNeutralityCents,
    };
  }

  _recordResult(entry) {
    this.totalSteps += 1;
    this.totalScore += entry.score;
    if (entry.isHit) {
      this.hits += 1;
      this.streak += 1;
    } else {
      this.streak = 0;
    }
    this.history.push({
      ts: new Date().toISOString(),
      mode: this.mode,
      divisionId: this.division.id,
      itemKey: this.task?.itemKey ?? this.mode,
      detail: this.task?.detail ?? '',
      ...entry,
    });
    if (this.history.length > 1000) {
      this.history.shift();
    }
  }

  _computeRevealNodes() {
    if (!this.task) {
      return [];
    }
    if (this.mode === 'interval') {
      if (!this._isTaskRelative() && Number.isFinite(this.task.targetCents)) {
        return [this.task.targetCents];
      }
      const base = this.anchorCents ?? this.task.rootCents;
      return [base, base + this.task.targetDeltaCents];
    }
    if (this.mode === 'chord') {
      if (!this._isTaskRelative() && Array.isArray(this.task.targetNotes)) {
        return this.task.targetNotes.slice();
      }
      const base = this.anchorCents ?? this.task.rootCents;
      return this.task.targetDeltas.map((d) => base + d);
    }
    if (this.mode === 'sequence') {
      return [this.task.targetCents ?? this.task.sequenceNotes[this.task.stepIndex + 1]];
    }
    return [this.task.targetCents];
  }

  _handleEvaluation(evalResult, { extra = {}, advanceSequence = false } = {}) {
    const appliedPenalty = this.stepPenalty;
    const adjustedScore = Math.max(-1, evalResult.score - appliedPenalty);
    const mergedResult = {
      ...evalResult,
      score: adjustedScore,
      penaltyApplied: appliedPenalty,
    };

    if (evalResult.isHit) {
      this._recordResult({
        score: adjustedScore,
        absErrorCents: evalResult.absErrorCents ?? null,
        isHit: true,
        retriesUsed: this.retriesUsed,
        penaltyApplied: appliedPenalty,
      });

      if (advanceSequence && this.mode === 'sequence') {
        const solvedDetail = this.task.detail ?? '';
        if (this.task.infinite) {
          const nextBase = this.task.targetCents;
          const pool = buildScalePool(this.division, this._poolOptions());
          const next = pickNextSequenceTarget({
            pool,
            baseCents: nextBase,
            division: this.division,
            intervalDirection: this.config.intervalDirection,
            minIntervalCents: this.config.minIntervalCents,
            maxIntervalCents: this.config.maxIntervalCents,
            allowedIntervalCents: this.config.allowedIntervalCents,
            overtoneNodes: this.overtoneNodes,
            rng: this.rng,
          });
          const nextStepIndex = (this.task.stepIndex ?? 0) + 1;
          this.task.stepIndex = nextStepIndex;
          this.task.referenceCents = nextBase;
          this.task.targetCents = next.targetCents;
          this.task.highlightedNodes = [nextBase];
          this.task.promptNotes = [nextBase, next.targetCents];
          this.task.sequenceNotes = [nextBase, next.targetCents];
          this.task.detail = next.detail;
          this.task.itemKey = next.itemKey;
          this.task.label = `Endlos-Sequenz (Schritt ${nextStepIndex + 1}): neuer Basiston leuchtet — finde den nächsten Ton`;
          this.retriesUsed = 0;
          this.stepPenalty = 0;
          this.effectiveNeutralityCents = this.config.neutralityCents;
          return {
            outcome: 'sequence_step',
            solvedDetail,
            nextPlayNotes: [next.targetCents],
            ...mergedResult,
            ...extra,
            prompt: this.getCurrentPrompt(),
          };
        }

        const nextStepIndex = this.task.stepIndex + 1;
        const maxSteps = this.task.sequenceNotes.length - 1;
        if (nextStepIndex < maxSteps) {
          const nextBase = this.task.sequenceNotes[nextStepIndex];
          const nextTarget = this.task.sequenceNotes[nextStepIndex + 1];
          this.task.stepIndex = nextStepIndex;
          this.task.referenceCents = nextBase;
          this.task.highlightedNodes = [nextBase];
          this.task.targetCents = nextTarget;
          this.task.detail = describeInterval(nextTarget - nextBase, this.division, { overtoneNodes: this.overtoneNodes });
          this.task.itemKey = intervalShortKey(nextTarget - nextBase, this.division, this.overtoneNodes);
          this.task.label = `Sequenz (Schritt ${nextStepIndex + 1}/${maxSteps}): Treffer! Nächster Ton`;
          this.retriesUsed = 0;
          this.stepPenalty = 0;
          this.effectiveNeutralityCents = this.config.neutralityCents;
          return {
            outcome: 'sequence_step',
            solvedDetail,
            ...mergedResult,
            ...extra,
            prompt: this.getCurrentPrompt(),
          };
        }
      }

      this.status = 'solved';
      this.revealedNodes = this._computeRevealNodes();
      return {
        outcome: 'hit',
        ...mergedResult,
        ...extra,
        prompt: this.getCurrentPrompt(),
      };
    }

    // Fehlversuch: prüfen, ob noch Retries frei sind
    if (this.retriesUsed < this.config.maxRetriesPerStep) {
      this.retriesUsed += 1;
      const retriesLeft = this.config.maxRetriesPerStep - this.retriesUsed;
      this.anchorCents = null;
      this.collectedChordNotes = [];
      return {
        outcome: 'retry',
        retriesLeft,
        ...mergedResult,
        ...extra,
        prompt: this.getCurrentPrompt(),
      };
    }

    // Retries erschöpft -> konfiguriertes Verhalten anwenden
    this._recordResult({
      score: adjustedScore,
      absErrorCents: evalResult.absErrorCents ?? null,
      isHit: false,
      retriesUsed: this.retriesUsed,
      penaltyApplied: appliedPenalty,
      behavior: this.config.retryExhaustedBehavior,
    });

    this.anchorCents = null;
    this.collectedChordNotes = [];

    if (this.config.retryExhaustedBehavior === 'repeat') {
      this.retriesUsed = 0;
      return {
        outcome: 'repeat',
        ...mergedResult,
        ...extra,
        prompt: this.getCurrentPrompt(),
      };
    }

    if (this.config.retryExhaustedBehavior === 'adaptive') {
      this.retriesUsed = 0;
      this.effectiveNeutralityCents = Math.min(600, Math.round(this.effectiveNeutralityCents * 1.5));
      return {
        outcome: 'adaptive',
        newNeutralityCents: this.effectiveNeutralityCents,
        ...mergedResult,
        ...extra,
        prompt: this.getCurrentPrompt(),
      };
    }

    // Standard: 'reveal'
    this.status = 'revealed';
    this.revealedNodes = this._computeRevealNodes();
    return {
      outcome: 'revealed',
      ...mergedResult,
      ...extra,
      prompt: this.getCurrentPrompt(),
    };
  }

  submitNote(actualCents) {
    if (!this.task || this.status !== 'active') {
      return { outcome: 'ignored', prompt: this.getCurrentPrompt() };
    }

    if (this.mode === 'interval') {
      if (!this._isTaskRelative()) {
        const evalResult = evaluateNoteAnswer({
          actualCents,
          targetCents: this.task.targetCents,
          neutralityCents: this.effectiveNeutralityCents,
          octaveEquivalent: this.config.octaveEquivalent,
        });
        return this._handleEvaluation(evalResult);
      }

      if (this.anchorCents === null) {
        this.anchorCents = actualCents;
        return {
          outcome: 'anchor',
          anchorCents: actualCents,
          prompt: this.getCurrentPrompt(),
        };
      }
      const rawDelta = actualCents - this.anchorCents;
      const isSimultaneous = this.task.intervalPlayback === 'simultaneous';
      const evalResult = evaluateNoteAnswer({
        actualCents: isSimultaneous ? Math.abs(rawDelta) : rawDelta,
        targetCents: isSimultaneous ? Math.abs(this.task.targetDeltaCents) : this.task.targetDeltaCents,
        neutralityCents: this.effectiveNeutralityCents,
        octaveEquivalent: this.config.octaveEquivalent,
      });
      return this._handleEvaluation(evalResult, { extra: { actualDelta: rawDelta, targetDelta: this.task.targetDeltaCents } });
    }

    if (this.mode === 'chord') {
      const isRelative = this._isTaskRelative();
      const needed = isRelative ? this.task.targetDeltas.length : this.task.targetNotes.length;
      if (isRelative && this.collectedChordNotes.length === 0) {
        this.anchorCents = actualCents;
      }
      this.collectedChordNotes.push(actualCents);
      if (this.collectedChordNotes.length < needed) {
        return {
          outcome: 'collecting',
          collectedCount: this.collectedChordNotes.length,
          expectedVoiceCount: needed,
          prompt: this.getCurrentPrompt(),
        };
      }
      const notes = this.collectedChordNotes.slice();
      this.collectedChordNotes = [];
      return this.submitChord(notes);
    }

    const evalResult = evaluateNoteAnswer({
      actualCents,
      targetCents: this.task.targetCents,
      neutralityCents: this.effectiveNeutralityCents,
      octaveEquivalent: this.config.octaveEquivalent,
    });

    return this._handleEvaluation(evalResult, { advanceSequence: this.mode === 'sequence' });
  }

  submitChord(actualCentsList, { preserveOrder = false } = {}) {
    if (!this.task || this.status !== 'active') {
      return { outcome: 'ignored', prompt: this.getCurrentPrompt() };
    }

    const actuals = Array.isArray(actualCentsList) ? actualCentsList.slice() : [];
    if (actuals.length === 0) {
      return { outcome: 'ignored', prompt: this.getCurrentPrompt() };
    }

    if (this.mode === 'interval') {
      if (!this._isTaskRelative()) {
        return this.submitNote(actuals[0]);
      }
      if (actuals.length < 2) {
        return this.submitNote(actuals[0]);
      }
      const isSimultaneous = this.task.intervalPlayback === 'simultaneous';
      let actualDelta;
      if (isSimultaneous) {
        const lo = Math.min(actuals[0], actuals[1]);
        const hi = Math.max(actuals[0], actuals[1]);
        actualDelta = hi - lo;
        this.anchorCents = lo;
      } else if (preserveOrder) {
        actualDelta = actuals[1] - actuals[0];
        this.anchorCents = actuals[0];
      } else {
        const lo = Math.min(actuals[0], actuals[1]);
        const hi = Math.max(actuals[0], actuals[1]);
        actualDelta = this.task.targetDeltaCents >= 0 ? hi - lo : lo - hi;
        this.anchorCents = this.task.targetDeltaCents >= 0 ? lo : hi;
      }
      const evalResult = evaluateNoteAnswer({
        actualCents: isSimultaneous ? Math.abs(actualDelta) : actualDelta,
        targetCents: isSimultaneous ? Math.abs(this.task.targetDeltaCents) : this.task.targetDeltaCents,
        neutralityCents: this.effectiveNeutralityCents,
        octaveEquivalent: this.config.octaveEquivalent,
      });
      return this._handleEvaluation(evalResult, { extra: { actualDelta, targetDelta: this.task.targetDeltaCents } });
    }

    if (this.mode === 'chord') {
      if (!this._isTaskRelative() && Array.isArray(this.task.targetNotes)) {
        const evalResult = evaluateChordAnswer({
          actualCentsList: actuals,
          targetCentsList: this.task.targetNotes,
          neutralityCents: this.effectiveNeutralityCents,
          octaveEquivalent: this.config.octaveEquivalent,
        });
        const avgErr = evalResult.matches.length > 0
          ? evalResult.matches.reduce((sum, m) => sum + m.absErrorCents, 0) / evalResult.matches.length
          : null;
        return this._handleEvaluation(
          { ...evalResult, absErrorCents: avgErr },
          { extra: { actualNotes: actuals.slice(), targetNotes: this.task.targetNotes.slice() } },
        );
      }

      const base = Math.min(...actuals);
      const actualDeltas = actuals.map((c) => c - base);
      this.anchorCents = base;
      const evalResult = evaluateChordAnswer({
        actualCentsList: actualDeltas,
        targetCentsList: this.task.targetDeltas,
        neutralityCents: this.effectiveNeutralityCents,
        octaveEquivalent: this.config.octaveEquivalent,
      });
      const avgErr = evalResult.matches.length > 0
        ? evalResult.matches.reduce((sum, m) => sum + m.absErrorCents, 0) / evalResult.matches.length
        : null;
      return this._handleEvaluation(
        { ...evalResult, absErrorCents: avgErr },
        { extra: { actualDeltas, targetDeltas: this.task.targetDeltas.slice() } },
      );
    }

    return this.submitNote(actuals[0]);
  }

  getStats() {
    return {
      totalSteps: this.totalSteps,
      hits: this.hits,
      hitRate: this.totalSteps > 0 ? this.hits / this.totalSteps : 0,
      avgScore: this.totalSteps > 0 ? this.totalScore / this.totalSteps : 0,
      totalScore: this.totalScore,
      streak: this.streak,
      history: this.history.slice(),
    };
  }
}
