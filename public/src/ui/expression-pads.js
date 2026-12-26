export const EXPRESSION_PAD_LABELS = Object.freeze({
  rotation: { label: 'Rotation (Transposition)', short: 'Rotation' },
  filterCutoff: { label: 'Filter-Cutoff', short: 'Cutoff' },
  harmonics: { label: 'Harmonics', short: 'Harmonics' },
  vibrato: { label: 'Vibrato-Stärke', short: 'Vibrato' },
  vibratoRate: { label: 'Vibrato-Länge (Tempo)', short: 'Vib-Tempo' },
  volume: { label: 'Lautstärke', short: 'Lautst.' },
  pitchArm: { label: 'Pitch (nächster Arm)', short: 'Arm-Pitch' },
});

const TARGET_ORDER = [
  'rotation',
  'pitchArm',
  'filterCutoff',
  'harmonics',
  'vibrato',
  'vibratoRate',
  'volume',
];

const MAX_PADS = 4;

function clamp01(value, fallback = 0.5) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, num));
}

function formatPadReadout(pad, turnsPerOctave = 1) {
  const val = clamp01(pad.value, 0.5);
  const amt = clamp01(pad.amount, 0.5);
  const delta = (val - 0.5) * 2;
  if (pad.target === 'rotation' || pad.target === 'pitchArm') {
    const safeTurns = Math.min(4, Math.max(0.25, Number(turnsPerOctave) || 1));
    const cents = Math.round(delta * (1200 / safeTurns) * amt);
    return `${cents > 0 ? '+' : ''}${cents}¢`;
  }
  const pct = Math.round(delta * amt * 100);
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

export class ExpressionPadsDock {
  constructor({
    dockEl,
    configBarEl,
    state,
    onPadValueChange,
    onPadsStructureChange,
  }) {
    this.dockEl = dockEl;
    this.configBarEl = configBarEl;
    this.state = state;
    this.onPadValueChange = onPadValueChange;
    this.onPadsStructureChange = onPadsStructureChange;

    this._padElements = new Map(); // id -> { root, track, fill, thumb, valueEl, labelEl }
    this._activePointers = new Map(); // pointerId -> { padId, track }
    this._configBarOpen = false;
    this._padSeq = 1;

    this._orientationMql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(orientation: portrait), (max-width: 640px)')
      : null;
    this._boundOrientationChange = () => this._updateOrientation();
    if (this._orientationMql) {
      if (typeof this._orientationMql.addEventListener === 'function') {
        this._orientationMql.addEventListener('change', this._boundOrientationChange);
      } else if (typeof this._orientationMql.addListener === 'function') {
        this._orientationMql.addListener(this._boundOrientationChange);
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._boundOrientationChange);
    }

    this._updateOrientation();
    this.syncFromState(state);
  }

  _getPads() {
    if (!this.state?.input) {
      return [];
    }
    if (!Array.isArray(this.state.input.expressionPads)) {
      this.state.input.expressionPads = [];
    }
    return this.state.input.expressionPads;
  }

  _isHorizontal() {
    if (this._orientationMql) {
      return this._orientationMql.matches;
    }
    if (typeof window !== 'undefined') {
      return window.innerHeight > window.innerWidth || window.innerWidth <= 640;
    }
    return false;
  }

  _updateOrientation() {
    if (!this.dockEl) {
      return;
    }
    const orientation = this._isHorizontal() ? 'horizontal' : 'vertical';
    const changed = this.dockEl.dataset.orientation !== orientation;
    this.dockEl.dataset.orientation = orientation;
    if (changed) {
      for (const pad of this._getPads()) {
        this._updatePadVisual(pad);
      }
    }
  }

  setConfigBarOpen(open) {
    this._configBarOpen = Boolean(open);
    if (this.configBarEl) {
      this.configBarEl.hidden = !this._configBarOpen;
    }
  }

  toggleConfigBar() {
    this.setConfigBarOpen(!this._configBarOpen);
    return this._configBarOpen;
  }

  get isConfigBarOpen() {
    return this._configBarOpen;
  }

  syncFromState(nextState) {
    this.state = nextState;
    const pads = this._getPads();

    this._updateOrientation();
    if (this.dockEl) {
      this.dockEl.hidden = pads.length === 0;
    }

    // Während ein Pad aktiv gezogen wird, keine Dock-Knoten neu aufbauen
    if (this._activePointers.size === 0) {
      this._renderDock(pads);
    } else {
      for (const pad of pads) {
        this._updatePadVisual(pad);
      }
    }

    this._renderConfigBar(pads);
  }

  _createNextPad() {
    const pads = this._getPads();
    const usedTargets = new Set(pads.map((p) => p.target));
    const defaultTarget = TARGET_ORDER.find((t) => !usedTargets.has(t)) ?? 'filterCutoff';
    let id = `pad-${this._padSeq}`;
    while (pads.some((p) => p.id === id)) {
      this._padSeq += 1;
      id = `pad-${this._padSeq}`;
    }
    this._padSeq += 1;
    return {
      id,
      target: defaultTarget,
      value: 0.5,
      amount: 0.5,
      springReturn: defaultTarget === 'rotation' ? false : false,
    };
  }

  _emitValueChange(pad) {
    const pads = this._getPads();
    this._updatePadVisual(pad);
    this.onPadValueChange?.(pad, pads);
  }

  _emitStructureChange() {
    const pads = this._getPads();
    if (this.dockEl) {
      this.dockEl.hidden = pads.length === 0;
    }
    this._renderDock(pads);
    this._renderConfigBar(pads);
    this.onPadsStructureChange?.(pads);
  }

  _updatePadVisual(pad) {
    const refs = this._padElements.get(pad.id);
    if (!refs) {
      return;
    }
    const val = clamp01(pad.value, 0.5);
    const horizontal = this._isHorizontal();
    const pct = val * 100;
    const minPct = Math.min(50, pct);
    const spanPct = Math.abs(pct - 50);

    if (horizontal) {
      refs.fill.style.left = `${minPct}%`;
      refs.fill.style.width = `${spanPct}%`;
      refs.fill.style.bottom = '';
      refs.fill.style.height = '';
      refs.thumb.style.left = `${pct}%`;
      refs.thumb.style.bottom = '';
    } else {
      refs.fill.style.bottom = `${minPct}%`;
      refs.fill.style.height = `${spanPct}%`;
      refs.fill.style.left = '';
      refs.fill.style.width = '';
      refs.thumb.style.bottom = `${pct}%`;
      refs.thumb.style.left = '';
    }

    const meta = EXPRESSION_PAD_LABELS[pad.target] ?? { short: pad.target, label: pad.target };
    refs.labelEl.textContent = meta.short;
    refs.valueEl.textContent = formatPadReadout(pad, this.state?.tuning?.turnsPerOctave);
    refs.root.dataset.target = pad.target;
    refs.track.setAttribute('aria-valuenow', String(Math.round(pct)));
    refs.track.setAttribute('aria-label', meta.label);
  }

  _computeValueFromPointer(event, track) {
    const rect = track.getBoundingClientRect();
    if (this._isHorizontal()) {
      const w = Math.max(1, rect.width);
      return clamp01((event.clientX - rect.left) / w, 0.5);
    }
    const h = Math.max(1, rect.height);
    return clamp01(1 - (event.clientY - rect.top) / h, 0.5);
  }

  _countPointersForPad(padId) {
    let count = 0;
    for (const info of this._activePointers.values()) {
      if (info.padId === padId) {
        count += 1;
      }
    }
    return count;
  }

  _renderDock(pads) {
    if (!this.dockEl) {
      return;
    }
    this._padElements.clear();
    this.dockEl.replaceChildren();

    if (pads.length === 0) {
      return;
    }

    for (const pad of pads) {
      const meta = EXPRESSION_PAD_LABELS[pad.target] ?? { short: pad.target, label: pad.target };
      const root = document.createElement('div');
      root.className = 'expr-pad';
      root.dataset.padId = pad.id;
      root.dataset.target = pad.target;

      const labelEl = document.createElement('div');
      labelEl.className = 'expr-pad-label';
      labelEl.textContent = meta.short;

      const track = document.createElement('div');
      track.className = 'expr-pad-track';
      track.tabIndex = 0;
      track.setAttribute('role', 'slider');
      track.setAttribute('aria-valuemin', '0');
      track.setAttribute('aria-valuemax', '100');
      track.setAttribute('aria-valuenow', String(Math.round(clamp01(pad.value, 0.5) * 100)));
      track.setAttribute('aria-label', meta.label);
      track.title = `${meta.label} — ziehen zum Modulieren, Doppelklick setzt auf Mitte zurück`;

      const centerLine = document.createElement('div');
      centerLine.className = 'expr-pad-center';

      const fill = document.createElement('div');
      fill.className = 'expr-pad-fill';

      const thumb = document.createElement('div');
      thumb.className = 'expr-pad-thumb';

      track.append(centerLine, fill, thumb);

      const valueEl = document.createElement('div');
      valueEl.className = 'expr-pad-value';

      const handleDown = (event) => {
        event.preventDefault();
        event.stopPropagation();
        try {
          track.setPointerCapture?.(event.pointerId);
        } catch {
          // Capture optional
        }
        this._activePointers.set(event.pointerId, { padId: pad.id, track });
        root.classList.add('is-active');
        pad.value = this._computeValueFromPointer(event, track);
        this._emitValueChange(pad);
      };

      const handleMove = (event) => {
        const info = this._activePointers.get(event.pointerId);
        if (!info || info.padId !== pad.id) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        pad.value = this._computeValueFromPointer(event, track);
        this._emitValueChange(pad);
      };

      const handleEnd = (event) => {
        const info = this._activePointers.get(event.pointerId);
        if (!info || info.padId !== pad.id) {
          return;
        }
        event.stopPropagation();
        this._activePointers.delete(event.pointerId);
        if (this._countPointersForPad(pad.id) === 0) {
          root.classList.remove('is-active');
          if (pad.springReturn && Math.abs(pad.value - 0.5) > 1e-4) {
            pad.value = 0.5;
            this._emitValueChange(pad);
          }
        }
      };

      const handleDblClick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        pad.value = 0.5;
        this._emitValueChange(pad);
      };

      const handleKeyDown = (event) => {
        const step = event.shiftKey ? 0.1 : 0.025;
        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
          event.preventDefault();
          pad.value = clamp01(pad.value + step, 0.5);
          this._emitValueChange(pad);
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
          event.preventDefault();
          pad.value = clamp01(pad.value - step, 0.5);
          this._emitValueChange(pad);
        } else if (event.key === '0' || event.key === 'Home') {
          event.preventDefault();
          pad.value = 0.5;
          this._emitValueChange(pad);
        }
      };

      track.addEventListener('pointerdown', handleDown);
      track.addEventListener('pointermove', handleMove);
      track.addEventListener('pointerup', handleEnd);
      track.addEventListener('pointercancel', handleEnd);
      track.addEventListener('lostpointercapture', handleEnd);
      track.addEventListener('dblclick', handleDblClick);
      track.addEventListener('keydown', handleKeyDown);

      root.append(labelEl, track, valueEl);
      this.dockEl.appendChild(root);
      this._padElements.set(pad.id, { root, track, fill, thumb, valueEl, labelEl });
      this._updatePadVisual(pad);
    }
  }

  _renderConfigBar(pads) {
    if (!this.configBarEl) {
      return;
    }
    this.configBarEl.replaceChildren();

    const header = document.createElement('div');
    header.className = 'expr-config-header';

    const title = document.createElement('span');
    title.className = 'expr-config-title';
    title.textContent = `Expression Pads (${pads.length}/${MAX_PADS}) — wirken global auf alle Stimmen`;

    const actions = document.createElement('div');
    actions.className = 'control-row';

    const btnAdd = document.createElement('button');
    btnAdd.type = 'button';
    btnAdd.className = 'btn btn-primary btn-compact';
    btnAdd.textContent = '+ Pad hinzufügen';
    btnAdd.disabled = pads.length >= MAX_PADS;
    btnAdd.addEventListener('click', () => {
      if (this._getPads().length >= MAX_PADS) {
        return;
      }
      this._getPads().push(this._createNextPad());
      this._emitStructureChange();
    });

    actions.appendChild(btnAdd);
    if (pads.length > 0) {
      const btnResetAll = document.createElement('button');
      btnResetAll.type = 'button';
      btnResetAll.className = 'btn btn-compact';
      btnResetAll.textContent = 'Alle Mitte';
      btnResetAll.addEventListener('click', () => {
        for (const pad of this._getPads()) {
          pad.value = 0.5;
          this._emitValueChange(pad);
        }
      });
      actions.appendChild(btnResetAll);
    }

    header.append(title, actions);
    this.configBarEl.appendChild(header);

    if (pads.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'modal-hint';
      empty.textContent = 'Keine Pads aktiv. Im Querformat erscheinen sie rechts neben der Helix, im Hochformat darunter (auch im Vollbild).';
      this.configBarEl.appendChild(empty);
      return;
    }

    const list = document.createElement('div');
    list.className = 'expr-config-list';

    for (const pad of pads) {
      const row = document.createElement('div');
      row.className = 'expr-config-row';

      const targetLabel = document.createElement('label');
      targetLabel.className = 'field';
      const targetSpan = document.createElement('span');
      targetSpan.textContent = 'Ziel';
      const select = document.createElement('select');
      for (const targetKey of TARGET_ORDER) {
        const opt = document.createElement('option');
        opt.value = targetKey;
        opt.textContent = EXPRESSION_PAD_LABELS[targetKey].label;
        select.appendChild(opt);
      }
      select.value = pad.target;
      select.addEventListener('change', () => {
        pad.target = select.value;
        this._emitStructureChange();
      });
      targetLabel.append(targetSpan, select);

      const strengthLabel = document.createElement('label');
      strengthLabel.className = 'field field-compact';
      const strengthSpan = document.createElement('span');
      const strengthStrong = document.createElement('strong');
      strengthStrong.textContent = `${Math.round(clamp01(pad.amount, 0.5) * 100)} %`;
      strengthSpan.append('Stärke: ', strengthStrong);
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '0';
      range.max = '100';
      range.value = String(Math.round(clamp01(pad.amount, 0.5) * 100));
      range.addEventListener('input', () => {
        const pct = Number(range.value);
        pad.amount = pct / 100;
        strengthStrong.textContent = `${pct} %`;
        this._emitValueChange(pad);
      });
      strengthLabel.append(strengthSpan, range);

      const springLabel = document.createElement('label');
      springLabel.className = 'toggle';
      springLabel.title = 'Beim Loslassen automatisch auf Mitte (0.5) zurückfedern';
      const springCheck = document.createElement('input');
      springCheck.type = 'checkbox';
      springCheck.checked = Boolean(pad.springReturn);
      springCheck.addEventListener('change', () => {
        pad.springReturn = springCheck.checked;
        this._emitStructureChange();
      });
      const springText = document.createElement('span');
      springText.textContent = 'Feder';
      springLabel.append(springCheck, springText);

      const btnCenter = document.createElement('button');
      btnCenter.type = 'button';
      btnCenter.className = 'btn btn-compact';
      btnCenter.textContent = 'Mitte';
      btnCenter.addEventListener('click', () => {
        pad.value = 0.5;
        this._emitValueChange(pad);
      });

      const btnRemove = document.createElement('button');
      btnRemove.type = 'button';
      btnRemove.className = 'btn btn-compact btn-danger';
      btnRemove.setAttribute('aria-label', 'Expression Pad entfernen');
      btnRemove.textContent = '✕';
      btnRemove.addEventListener('click', () => {
        const next = this._getPads().filter((p) => p.id !== pad.id);
        this.state.input.expressionPads = next;
        this._emitStructureChange();
      });

      row.append(targetLabel, strengthLabel, springLabel, btnCenter, btnRemove);
      list.appendChild(row);
    }

    this.configBarEl.appendChild(list);
  }

  destroy() {
    this._activePointers.clear();
    if (this._orientationMql) {
      if (typeof this._orientationMql.removeEventListener === 'function') {
        this._orientationMql.removeEventListener('change', this._boundOrientationChange);
      } else if (typeof this._orientationMql.removeListener === 'function') {
        this._orientationMql.removeListener(this._boundOrientationChange);
      }
      this._orientationMql = null;
    }
    if (typeof window !== 'undefined' && this._boundOrientationChange) {
      window.removeEventListener('resize', this._boundOrientationChange);
    }
  }
}
