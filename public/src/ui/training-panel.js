import { OVERTONE_DIVISION_ID, PRESET_DIVISIONS, formatCentsAsNote } from '../core/tuning.js';
import { CHORD_CATALOG_12, INTERVAL_CATALOG_12, buildScalePool } from '../training/generators.js';
import { computeTrainingBreakdown } from '../training/analytics.js';
import { TRAINING_PRESETS } from '../training/presets.js';

const MODE_LABELS = {
  free: 'Free Play',
  absolute: 'Absolutes Gehör',
  relative: 'Relatives Gehör',
  sequence: 'Sequenzen',
  interval: 'Intervalle',
  chord: 'Akkorde',
};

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
    onOpenSettingsTab,
    onApplyTrainingPreset,
    onPracticeWeakness,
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
    this.onOpenSettingsTab = onOpenSettingsTab;
    this.onApplyTrainingPreset = onApplyTrainingPreset;
    this.onPracticeWeakness = onPracticeWeakness;

    this.els = {
      mode: root.querySelector('#ctrl-training-mode'),
      preset: root.querySelector('#ctrl-training-preset'),
      bar: root.querySelector('#training-bar'),
      btnReplay: root.querySelector('#btn-training-replay'),
      btnReplayBase: root.querySelector('#btn-training-replay-base'),
      btnNext: root.querySelector('#btn-training-next'),
      btnResetAnchor: root.querySelector('#btn-training-anchor-reset'),
      btnOpenSettings: root.querySelector('#btn-open-training-tab'),
      btnResetStats: root.querySelector('#btn-training-stats-reset'),
      tabModeLabel: root.querySelector('#training-tab-mode-label'),
      neutrality: root.querySelector('#ctrl-neutrality-cents'),
      neutralityVal: root.querySelector('#val-neutrality-cents'),
      octaveEq: root.querySelector('#ctrl-octave-equivalent'),
      maxRetries: root.querySelector('#ctrl-max-retries'),
      retryBehavior: root.querySelector('#ctrl-retry-behavior'),
      autoAdvance: root.querySelector('#ctrl-auto-advance'),
      cfgAutoAdvanceDelayWrap: root.querySelector('#cfg-auto-advance-delay-wrap'),
      autoAdvanceDelay: root.querySelector('#ctrl-auto-advance-delay'),
      autoAdvanceDelayVal: root.querySelector('#val-auto-advance-delay'),
      modeConfigHint: root.querySelector('#training-mode-config-hint'),
      modeConfig: root.querySelector('#training-mode-config'),
      cfgAbsoluteWrap: root.querySelector('#cfg-absolute-wrap'),
      absMin: root.querySelector('#ctrl-abs-min'),
      absMax: root.querySelector('#ctrl-abs-max'),
      cfgIntervalPlaybackWrap: root.querySelector('#cfg-interval-playback-wrap'),
      intervalPlayback: root.querySelector('#ctrl-interval-playback'),
      cfgChordPlaybackWrap: root.querySelector('#cfg-chord-playback-wrap'),
      chordPlayback: root.querySelector('#ctrl-chord-playback'),
      chordInversions: root.querySelector('#ctrl-chord-inversions'),
      chordChips: root.querySelector('#ctrl-chord-chips'),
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
      analytics: root.querySelector('#training-analytics'),
    };

    this._populatePresets();
    this._renderIntervalChips();
    this._renderChordChips();
    this._bindEvents();
    this.syncFromState(state);
    this.renderAnalytics(state.results);
  }

  _populatePresets() {
    const selectEl = this.els.preset;
    if (!selectEl) {
      return;
    }
    selectEl.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Übungs-Preset…';
    selectEl.appendChild(placeholder);
    for (const preset of TRAINING_PRESETS) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      selectEl.appendChild(opt);
    }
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

  _renderChordChips() {
    const container = this.els.chordChips;
    if (!container) {
      return;
    }
    container.replaceChildren();
    for (const item of CHORD_CATALOG_12) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-compact chip-btn';
      btn.dataset.chordName = item.name;
      btn.title = item.name;
      btn.textContent = item.short;
      btn.addEventListener('click', () => {
        const current = Array.isArray(this.state.training.allowedChordNames)
          ? this.state.training.allowedChordNames.slice()
          : [];
        const idx = current.indexOf(item.name);
        if (idx >= 0) {
          current.splice(idx, 1);
        } else {
          current.push(item.name);
        }
        this.state.training.allowedChordNames = current;
        this._syncChordChips();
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

  _syncChordChips() {
    const container = this.els.chordChips;
    if (!container) {
      return;
    }
    const allowed = Array.isArray(this.state.training.allowedChordNames)
      ? this.state.training.allowedChordNames
      : [];
    const showChips = this.state.tuning?.divisionId !== OVERTONE_DIVISION_ID && isTwelveTet(this.division);
    container.hidden = !showChips;
    for (const btn of container.querySelectorAll('button[data-chord-name]')) {
      const name = btn.dataset.chordName;
      const isActive = allowed.includes(name);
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

    this.els.preset?.addEventListener('change', () => {
      const presetId = this.els.preset.value;
      if (!presetId) {
        return;
      }
      this.onApplyTrainingPreset?.(presetId);
      this.els.preset.value = '';
    });

    this.els.btnReplay?.addEventListener('click', () => this.onReplay?.());
    this.els.btnReplayBase?.addEventListener('click', () => this.onReplayBase?.());
    this.els.btnNext?.addEventListener('click', () => this.onNext?.());
    this.els.btnResetAnchor?.addEventListener('click', () => this.onResetAnchor?.());
    this.els.btnOpenSettings?.addEventListener('click', () => this.onOpenSettingsTab?.());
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

    this.els.autoAdvance?.addEventListener('change', () => {
      this.state.training.autoAdvanceOnHit = this.els.autoAdvance.checked;
      this.syncFromState(this.state);
      this.onConfigChange?.(this.state, { regenerate: false });
    });

    this.els.autoAdvanceDelay?.addEventListener('input', () => {
      this.state.training.autoAdvanceDelayMs = Number(this.els.autoAdvanceDelay.value);
      this._updateLabels();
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

    this.els.chordInversions?.addEventListener('change', () => {
      this.state.training.chordAllowInversions = this.els.chordInversions.checked;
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
    if (this.els.autoAdvanceDelayVal) {
      this.els.autoAdvanceDelayVal.textContent = `${((this.state.training.autoAdvanceDelayMs ?? 900) / 1000).toFixed(2)} s`;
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
    if (this.els.tabModeLabel) {
      this.els.tabModeLabel.textContent = `Aktiver Modus: ${MODE_LABELS[this.state.training.mode] ?? this.state.training.mode}`;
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
    this._syncChordChips();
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
    if (this.els.autoAdvance) {
      this.els.autoAdvance.checked = Boolean(t.autoAdvanceOnHit);
    }
    if (this.els.cfgAutoAdvanceDelayWrap) {
      this.els.cfgAutoAdvanceDelayWrap.hidden = !t.autoAdvanceOnHit;
    }
    if (this.els.autoAdvanceDelay) {
      this.els.autoAdvanceDelay.value = String(t.autoAdvanceDelayMs ?? 900);
    }

    if (this.els.modeConfigHint) {
      this.els.modeConfigHint.hidden = inTraining;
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
    if (this.els.chordInversions) {
      this.els.chordInversions.checked = Boolean(t.chordAllowInversions);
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
    this._syncChordChips();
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

  renderAnalytics(history = []) {
    const container = this.els.analytics;
    if (!container) {
      return;
    }
    const breakdown = computeTrainingBreakdown(history);
    container.replaceChildren();

    if (breakdown.total === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-note';
      empty.textContent = 'Noch keine Trainings-Ergebnisse vorhanden.';
      container.appendChild(empty);
      return;
    }

    const modeTitle = document.createElement('h4');
    modeTitle.className = 'analytics-section-title';
    modeTitle.textContent = `Nach Modus (${breakdown.hits}/${breakdown.total}, Ø ${breakdown.avgScore.toFixed(2)})`;
    const modeList = document.createElement('ul');
    modeList.className = 'analytics-list';

    for (const row of breakdown.byMode) {
      const li = document.createElement('li');
      li.className = 'analytics-row';
      const name = document.createElement('strong');
      name.textContent = row.label ?? row.key;
      const meta = document.createElement('span');
      meta.className = row.avgScore >= 0.35 ? 'tone-hit' : (row.avgScore < 0 ? 'tone-miss' : 'analytics-meta');
      const errText = row.avgAbsErrorCents !== null ? ` · Δ ${row.avgAbsErrorCents.toFixed(1)}¢` : '';
      meta.textContent = `${row.hits}/${row.count} (${Math.round(row.hitRate * 100)}%) · Ø ${row.avgScore.toFixed(2)}${errText}`;
      li.append(name, meta);
      modeList.appendChild(li);
    }

    container.append(modeTitle, modeList);

    if (breakdown.byItem.length > 0) {
      const itemHeader = document.createElement('div');
      itemHeader.className = 'side-pane-header-row';
      const itemTitle = document.createElement('h4');
      itemTitle.className = 'analytics-section-title';
      itemTitle.textContent = 'Größte Abweichungen / Schwächen';
      itemHeader.appendChild(itemTitle);

      if (typeof this.onPracticeWeakness === 'function') {
        const drillBtn = document.createElement('button');
        drillBtn.type = 'button';
        drillBtn.className = 'btn btn-primary btn-compact';
        drillBtn.textContent = 'Top-3 Schwächen üben';
        drillBtn.addEventListener('click', () => {
          this.onPracticeWeakness(breakdown.byItem.slice(0, 3));
        });
        itemHeader.appendChild(drillBtn);
      }

      const itemList = document.createElement('ul');
      itemList.className = 'analytics-list';

      for (const row of breakdown.byItem.slice(0, 8)) {
        const li = document.createElement('li');
        li.className = 'analytics-row';
        const left = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = row.key;
        const meta = document.createElement('span');
        meta.className = row.avgScore >= 0.35 ? 'tone-hit' : (row.avgScore < 0 ? 'tone-miss' : 'analytics-meta');
        const errText = row.avgAbsErrorCents !== null ? ` · Δ ${row.avgAbsErrorCents.toFixed(1)}¢` : '';
        meta.textContent = ` ${row.hits}/${row.count} · Ø ${row.avgScore.toFixed(2)}${errText}`;
        left.append(name, meta);
        li.appendChild(left);

        if (typeof this.onPracticeWeakness === 'function') {
          const practiceBtn = document.createElement('button');
          practiceBtn.type = 'button';
          practiceBtn.className = 'btn btn-compact';
          practiceBtn.textContent = 'Üben';
          practiceBtn.addEventListener('click', () => {
            this.onPracticeWeakness([row]);
          });
          li.appendChild(practiceBtn);
        }
        itemList.appendChild(li);
      }

      container.append(itemHeader, itemList);
    }
  }
}
