export class TrainingPanel {
  constructor(root, state, {
    onModeChange,
    onConfigChange,
    onReplay,
    onNext,
    onResetAnchor,
    onResetStats,
  }) {
    this.root = root;
    this.state = state;
    this.onModeChange = onModeChange;
    this.onConfigChange = onConfigChange;
    this.onReplay = onReplay;
    this.onNext = onNext;
    this.onResetAnchor = onResetAnchor;
    this.onResetStats = onResetStats;

    this.els = {
      mode: root.querySelector('#ctrl-training-mode'),
      bar: root.querySelector('#training-bar'),
      btnReplay: root.querySelector('#btn-training-replay'),
      btnNext: root.querySelector('#btn-training-next'),
      btnResetAnchor: root.querySelector('#btn-training-anchor-reset'),
      btnResetStats: root.querySelector('#btn-training-stats-reset'),
      neutrality: root.querySelector('#ctrl-neutrality-cents'),
      neutralityVal: root.querySelector('#val-neutrality-cents'),
      octaveEq: root.querySelector('#ctrl-octave-equivalent'),
      maxRetries: root.querySelector('#ctrl-max-retries'),
      retryBehavior: root.querySelector('#ctrl-retry-behavior'),
      feedback: root.querySelector('#training-feedback'),
      stats: root.querySelector('#training-stats'),
    };

    this._bindEvents();
    this.syncFromState(state);
  }

  _bindEvents() {
    this.els.mode?.addEventListener('change', () => {
      this.state.training.mode = this.els.mode.value;
      this.syncFromState(this.state);
      this.onModeChange?.(this.state.training.mode);
    });

    this.els.btnReplay?.addEventListener('click', () => this.onReplay?.());
    this.els.btnNext?.addEventListener('click', () => this.onNext?.());
    this.els.btnResetAnchor?.addEventListener('click', () => this.onResetAnchor?.());
    this.els.btnResetStats?.addEventListener('click', () => this.onResetStats?.());

    this.els.neutrality?.addEventListener('input', () => {
      this.state.training.neutralityCents = Number(this.els.neutrality.value);
      this._updateLabels();
      this.onConfigChange?.(this.state);
    });

    this.els.octaveEq?.addEventListener('change', () => {
      this.state.training.octaveEquivalent = this.els.octaveEq.checked;
      this.onConfigChange?.(this.state);
    });

    this.els.maxRetries?.addEventListener('change', () => {
      this.state.training.maxRetriesPerStep = Number(this.els.maxRetries.value);
      this.onConfigChange?.(this.state);
    });

    this.els.retryBehavior?.addEventListener('change', () => {
      this.state.training.retryExhaustedBehavior = this.els.retryBehavior.value;
      this.onConfigChange?.(this.state);
    });
  }

  _updateLabels() {
    if (this.els.neutralityVal) {
      this.els.neutralityVal.textContent = `${this.state.training.neutralityCents}¢`;
    }
  }

  syncFromState(nextState) {
    this.state = nextState;
    const t = this.state.training;
    const inTraining = t.mode !== 'free';

    if (this.els.mode) {
      this.els.mode.value = t.mode;
    }
    if (this.els.bar) {
      this.els.bar.hidden = !inTraining;
    }
    if (this.els.btnResetAnchor) {
      this.els.btnResetAnchor.hidden = !(t.mode === 'interval' || t.mode === 'chord');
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
      if (prompt?.active && prompt.detail && prompt.status !== 'active') {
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
