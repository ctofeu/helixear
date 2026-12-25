import { OVERTONE_DIVISION_ID, PRESET_DIVISIONS, formatCentsAsNote } from '../core/tuning.js';
import { INTERVAL_CATALOG_12, buildScalePool } from '../training/generators.js';

function isTwelveTet(division) {
  return division?.id === '12-tet' || (division?.isEdo && division?.stepsPerOctave === 12);
}

export class TrainingPanel {
  constructor(root, state, {
    onModeChange,
    onConfigChange,
    onReplay,
    onReplayBase,
    onNext,
    onResetAnchor,
    onResetStats,
  }) {
    this.root = root;
    this.state = state;
    this.division = PRESET_DIVISIONS['12-tet'];
    this.onModeChange = onModeChange;
    this.onConfigChange = onConfigChange;
    this.onReplay = onReplay;
    this.onReplayBase = onReplayBase;
    this.onNext = onNext;
    this.onResetAnchor = onResetAnchor;
    this.onResetStats = onResetStats;

    this.els = {
      mode: root.querySelector('#ctrl-training-mode'),
      bar: root.querySelector('#training-bar'),
      btnReplay: root.querySelector('#btn-training-replay'),
      btnReplayBase: root.querySelector('#btn-training-replay-base'),
      btnNext: root.querySelector('#btn-training-next'),
      btnResetAnchor: root.querySelector('#btn-training-anchor-reset'),
      btnResetStats: root.querySelector('#btn-training-stats-reset'),
      neutrality: root.querySelector('#ctrl-neutrality-cents'),
      neutralityVal: root.querySelector('#val-neutrality-cents'),
      octaveEq: root.querySelector('#ctrl-octave-equivalent'),
      maxRetries: root.querySelector('#ctrl-max-retries'),
      retryBehavior: root.querySelector('#ctrl-retry-behavior'),
      modeConfig: root.querySelector('#training-mode-config'),
      cfgAbsoluteWrap: root.querySelector('#cfg-absolute-wrap'),
      absMin: root.querySelector('#ctrl-abs-min'),
      absMax: root.querySelector('#ctrl-abs-max'),
      cfgIntervalPlaybackWrap: root.querySelector('#cfg-interval-playback-wrap'),
      intervalPlayback: root.querySelector('#ctrl-interval-playback'),
      cfgChordPlaybackWrap: root.querySelector('#cfg-chord-playback-wrap'),
      chordPlayback: root.querySelector('#ctrl-chord-playback'),
      cfgIntervalFilterWrap: root.querySelector('#cfg-interval-filter-wrap'),
      intervalDirection: root.querySelector('#ctrl-interval-direction'),
      minInterval: root.querySelector('#ctrl-min-interval'),
      maxInterval: root.querySelector('#ctrl-max-interval'),
      intervalChips: root.querySelector('#ctrl-interval-chips'),
      cfgSequenceWrap: root.querySelector('#cfg-sequence-wrap'),
      seqInfinite: root.querySelector('#ctrl-seq-infinite'),
      cfgSeqLengthWrap: root.querySelector('#cfg-seq-length-wrap'),
      seqLength: root.querySelector('#ctrl-seq-length'),
      seqTempo: root.querySelector('#ctrl-seq-tempo'),
      seqTempoVal: root.querySelector('#val-seq-tempo'),
      cfgSeqPenaltyWrap: root.querySelector('#cfg-seq-penalty-wrap'),
      seqPenalty: root.querySelector('#ctrl-seq-penalty'),
      seqPenaltyVal: root.querySelector('#val-seq-penalty'),
      feedback: root.querySelector('#training-feedback'),
      stats: root.querySelector('#training-stats'),
    };

    this._renderIntervalChips();
    this._bindEvents();
    this.syncFromState(state);
  }

  _renderIntervalChips() {
    const container = this.els.intervalChips;
    if (!container) {
      return;
    }
    container.replaceChildren();
    for (const item of INTERVAL_CATALOG_12) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-compact chip-btn';
      btn.dataset.intervalCents = String(item.cents);
      btn.title = `${item.name} (${item.cents}¢)`;
      btn.textContent = item.short;
      btn.addEventListener('click', () => {
        const current = Array.isArray(this.state.training.allowedIntervalCents)
          ? this.state.training.allowedIntervalCents.slice()
          : [];
        const idx = current.indexOf(item.cents);
        if (idx >= 0) {
          current.splice(idx, 1);
        } else {
          current.push(item.cents);
          current.sort((a, b) => a - b);
        }
        this.state.training.allowedIntervalCents = current;
        this._syncIntervalChips();
        this.onConfigChange?.(this.state, { regenerate: true });
      });
      container.appendChild(btn);
    }
  }

  _syncIntervalChips() {
    const container = this.els.intervalChips;
    if (!container) {
      return;
    }
    const allowed = Array.isArray(this.state.training.allowedIntervalCents)
      ? this.state.training.allowedIntervalCents
      : [];
    const showChips = this.state.tuning?.divisionId !== OVERTONE_DIVISION_ID && isTwelveTet(this.division);
    container.hidden = !showChips;
    for (const btn of container.querySelectorAll('button[data-interval-cents]')) {
      const cents = Number(btn.dataset.intervalCents);
      const isActive = allowed.includes(cents);
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    }
  }

  _bindEvents() {
    this.els.mode?.addEventListener('change', () => {
      this.state.training.mode = this.els.mode.value;
      this.syncFromState(this.state);
      this.onModeChange?.(this.state.training.mode);
    });

    this.els.btnReplay?.addEventListener('click', () => this.onReplay?.());
    this.els.btnReplayBase?.addEventListener('click', () => this.onReplayBase?.());
    this.els.btnNext?.addEventListener('click', () => this.onNext?.());
    this.els.btnResetAnchor?.addEventListener('click', () => this.onResetAnchor?.());
    this.els.btnResetStats?.addEventListener('click', () => this.onResetStats?.());

    this.els.neutrality?.addEventListener('input', () => {
      this.state.training.neutralityCents = Number(this.els.neutrality.value);
      this._updateLabels();
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.octaveEq?.addEventListener('change', () => {
      this.state.training.octaveEquivalent = this.els.octaveEq.checked;
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.maxRetries?.addEventListener('change', () => {
      this.state.training.maxRetriesPerStep = Number(this.els.maxRetries.value);
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.retryBehavior?.addEventListener('change', () => {
      this.state.training.retryExhaustedBehavior = this.els.retryBehavior.value;
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.absMin?.addEventListener('change', () => {
      const val = this.els.absMin.value === '' ? null : Number(this.els.absMin.value);
      this.state.training.absoluteMinCents = val;
      if (val !== null && this.state.training.absoluteMaxCents !== null && this.state.training.absoluteMaxCents < val) {
        this.state.training.absoluteMaxCents = val;
      }
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.absMax?.addEventListener('change', () => {
      const val = this.els.absMax.value === '' ? null : Number(this.els.absMax.value);
      this.state.training.absoluteMaxCents = val;
      if (val !== null && this.state.training.absoluteMinCents !== null && this.state.training.absoluteMinCents > val) {
        this.state.training.absoluteMinCents = val;
      }
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.intervalPlayback?.addEventListener('change', () => {
      this.state.training.intervalPlayback = this.els.intervalPlayback.value;
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.chordPlayback?.addEventListener('change', () => {
      this.state.training.chordPlayback = this.els.chordPlayback.value;
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.intervalDirection?.addEventListener('change', () => {
      this.state.training.intervalDirection = this.els.intervalDirection.value;
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.minInterval?.addEventListener('change', () => {
      const val = Math.max(0, Math.min(2400, Math.round(Number(this.els.minInterval.value) || 0)));
      this.state.training.minIntervalCents = val;
      if (this.state.training.maxIntervalCents < val) {
        this.state.training.maxIntervalCents = val;
      }
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.maxInterval?.addEventListener('change', () => {
      const val = Math.max(this.state.training.minIntervalCents, Math.min(3600, Math.round(Number(this.els.maxInterval.value) || 1200)));
      this.state.training.maxIntervalCents = val;
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.seqInfinite?.addEventListener('change', () => {
      this.state.training.sequenceInfinite = this.els.seqInfinite.checked;
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.seqLength?.addEventListener('change', () => {
      this.state.training.sequenceLength = Math.max(2, Math.min(8, Math.round(Number(this.els.seqLength.value) || 4)));
      this.onConfigChange?.(this.state, { regenerate: true });
    });

    this.els.seqTempo?.addEventListener('input', () => {
      this.state.training.sequenceTempoBpm = Number(this.els.seqTempo.value);
      this._updateLabels();
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.seqPenalty?.addEventListener('input', () => {
      this.state.training.sequenceBasePenalty = Number(this.els.seqPenalty.value) / 100;
      this._updateLabels();
      this.onConfigChange?.(this.state, { regenerate: false });
    });
  }

  _updateLabels() {
    if (this.els.neutralityVal) {
      this.els.neutralityVal.textContent = `${this.state.training.neutralityCents}¢`;
    }
    if (this.els.seqTempoVal) {
      this.els.seqTempoVal.textContent = `${this.state.training.sequenceTempoBpm ?? 110} BPM`;
    }
    const penalty = Number(this.state.training.sequenceBasePenalty ?? 0.2);
    if (this.els.seqPenaltyVal) {
      this.els.seqPenaltyVal.textContent = `−${penalty.toFixed(2)}`;
    }
    if (this.els.btnReplayBase) {
      this.els.btnReplayBase.textContent = penalty > 0
        ? `Basiston + Ziel (−${penalty.toFixed(2)})`
        : 'Basiston + Ziel';
    }
  }

  syncHelixOptions(nextState, division = this.division, overtoneNodes = null) {
    this.state = nextState;
    this.division = division;
    const pool = buildScalePool(division, {
      minCents: nextState.tuning.minCents,
      maxCents: nextState.tuning.maxCents,
      overtoneNodes,
    });

    const minLabel = `Helix-Min (${formatCentsAsNote(nextState.tuning.minCents)})`;
    const maxLabel = `Helix-Max (${formatCentsAsNote(nextState.tuning.maxCents)})`;

    const fillSelect = (selectEl, defaultLabel, selectedVal) => {
      if (!selectEl) {
        return;
      }
      selectEl.replaceChildren();
      const defOpt = document.createElement('option');
      defOpt.value = '';
      defOpt.textContent = defaultLabel;
      selectEl.appendChild(defOpt);
      for (const entry of pool) {
        const opt = document.createElement('option');
        opt.value = String(entry.absCents);
        opt.textContent = entry.partial !== undefined
          ? `${entry.label} (${formatCentsAsNote(entry.absCents)})`
          : `${entry.label}${entry.octave}`;
        selectEl.appendChild(opt);
      }
      if (selectedVal === null || selectedVal === undefined) {
        selectEl.value = '';
      } else {
        const match = [...selectEl.options].find((o) => o.value !== '' && Math.abs(Number(o.value) - selectedVal) < 1);
        selectEl.value = match ? match.value : '';
      }
    };

    fillSelect(this.els.absMin, minLabel, nextState.training.absoluteMinCents);
    fillSelect(this.els.absMax, maxLabel, nextState.training.absoluteMaxCents);
    this._syncIntervalChips();
  }

  syncFromState(nextState) {
    this.state = nextState;
    const t = this.state.training;
    const inTraining = t.mode !== 'free';
    const isAbsolute = t.mode === 'absolute';
    const isRelative = t.mode === 'relative';
    const isInterval = t.mode === 'interval';
    const isChord = t.mode === 'chord';
    const isSequence = t.mode === 'sequence';
    const isInfSeq = isSequence && Boolean(t.sequenceInfinite);
    const needsRelativeAnchor = (isInterval && t.intervalPlayback === 'simultaneous')
      || (isChord && t.chordPlayback === 'simultaneous');

    if (this.els.mode) {
      this.els.mode.value = t.mode;
    }
    if (this.els.bar) {
      this.els.bar.hidden = !inTraining;
    }
    if (this.els.btnReplay) {
      this.els.btnReplay.textContent = isInfSeq ? 'Zielton abspielen' : 'Vorgabe abspielen';
    }
    if (this.els.btnReplayBase) {
      this.els.btnReplayBase.hidden = !isInfSeq;
    }
    if (this.els.btnResetAnchor) {
      this.els.btnResetAnchor.hidden = !needsRelativeAnchor;
    }
    if (this.els.neutrality) {
      this.els.neutrality.value = String(t.neutralityCents);
    }
    if (this.els.octaveEq) {
      this.els.octaveEq.checked = Boolean(t.octaveEquivalent);
    }
    if (this.els.maxRetries) {
      this.els.maxRetries.value = String(t.maxRetriesPerStep);
    }
    if (this.els.retryBehavior) {
      this.els.retryBehavior.value = t.retryExhaustedBehavior;
    }

    if (this.els.modeConfig) {
      this.els.modeConfig.hidden = !inTraining;
    }
    if (this.els.cfgAbsoluteWrap) {
      this.els.cfgAbsoluteWrap.hidden = !isAbsolute;
    }
    if (this.els.cfgIntervalPlaybackWrap) {
      this.els.cfgIntervalPlaybackWrap.hidden = !isInterval;
    }
    if (this.els.intervalPlayback) {
      this.els.intervalPlayback.value = t.intervalPlayback ?? 'sequential';
    }
    if (this.els.cfgChordPlaybackWrap) {
      this.els.cfgChordPlaybackWrap.hidden = !isChord;
    }
    if (this.els.chordPlayback) {
      this.els.chordPlayback.value = t.chordPlayback ?? 'simultaneous';
    }
    if (this.els.cfgIntervalFilterWrap) {
      this.els.cfgIntervalFilterWrap.hidden = !(isRelative || isInterval || isSequence);
    }
    if (this.els.intervalDirection) {
      this.els.intervalDirection.value = t.intervalDirection ?? 'both';
    }
    if (this.els.minInterval && document.activeElement !== this.els.minInterval) {
      this.els.minInterval.value = String(t.minIntervalCents ?? 100);
    }
    if (this.els.maxInterval && document.activeElement !== this.els.maxInterval) {
      this.els.maxInterval.value = String(t.maxIntervalCents ?? 1200);
    }
    if (this.els.cfgSequenceWrap) {
      this.els.cfgSequenceWrap.hidden = !isSequence;
    }
    if (this.els.seqInfinite) {
      this.els.seqInfinite.checked = Boolean(t.sequenceInfinite);
    }
    if (this.els.cfgSeqLengthWrap) {
      this.els.cfgSeqLengthWrap.hidden = !isSequence || Boolean(t.sequenceInfinite);
    }
    if (this.els.seqLength && document.activeElement !== this.els.seqLength) {
      this.els.seqLength.value = String(t.sequenceLength ?? 4);
    }
    if (this.els.seqTempo) {
      this.els.seqTempo.value = String(t.sequenceTempoBpm ?? 110);
    }
    if (this.els.cfgSeqPenaltyWrap) {
      this.els.cfgSeqPenaltyWrap.hidden = !isInfSeq;
    }
    if (this.els.seqPenalty) {
      this.els.seqPenalty.value = String(Math.round((t.sequenceBasePenalty ?? 0.2) * 100));
    }

    this._syncIntervalChips();
    this._updateLabels();
  }

  renderFeedback({ prompt, feedbackText = '', tone = 'neutral', stats = null }) {
    if (this.els.feedback) {
      this.els.feedback.dataset.tone = tone;
      const lines = [];
      if (feedbackText) {
        lines.push(feedbackText);
      } else if (prompt?.active) {
        lines.push(prompt.label);
      }
      if (prompt?.active && prompt.detail && prompt.status !== 'active' && !feedbackText.includes(prompt.detail)) {
        lines.push(`(${prompt.detail})`);
      } else if (prompt?.active && prompt.effectiveNeutralityCents !== this.state.training.neutralityCents) {
        lines.push(`· Toleranz adaptiv: ${prompt.effectiveNeutralityCents}¢`);
      }
      this.els.feedback.textContent = lines.join(' ');
    }

    if (this.els.stats && stats) {
      const hitPct = Math.round(stats.hitRate * 100);
      const avg = stats.totalSteps > 0 ? stats.avgScore.toFixed(2) : '—';
      this.els.stats.replaceChildren();
      for (const [label, val] of [
        ['Treffer', `${stats.hits}/${stats.totalSteps} (${hitPct}%)`],
        ['Ø Score', avg],
        ['Serie', String(stats.streak)],
      ]) {
        const span = document.createElement('span');
        span.className = 'pill';
        span.textContent = `${label}: ${val}`;
        this.els.stats.appendChild(span);
      }
    }
  }
}
