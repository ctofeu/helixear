import { OVERTONE_DIVISION_ID, PRESET_DIVISIONS } from '../core/tuning.js';
import { SCALA_EXAMPLES, parseScalaKbm, parseScalaScl } from '../core/scala-parser.js';
import { parseCustomDivisionInput } from '../storage/persistence.js';
import { resolveHelixConfigs } from './spiral-geometry.js';

const PRESET_TEMPLATES = {
  '31-tet': {
    name: '31-TET',
    kind: 'edo',
    edoSteps: 31,
    centsText: '',
    labelsText: '',
  },
  'just-intonation': {
    name: 'Reine Stimmung (JI)',
    kind: 'cents',
    edoSteps: 12,
    centsText: '0, 111.7, 203.9, 315.6, 386.3, 498.0, 590.2, 702.0, 813.7, 884.4, 996.1, 1088.3',
    labelsText: '1/1, 16/15, 9/8, 6/5, 5/4, 4/3, 45/32, 3/2, 8/5, 5/3, 16/9, 15/8',
  },
  pentatonic: {
    name: 'Pentatonik (5)',
    kind: 'cents',
    edoSteps: 5,
    centsText: '0, 200, 400, 700, 900',
    labelsText: 'C, D, E, G, A',
  },
};

const INTERVAL_OFFSET_OPTIONS = Object.freeze([
  { label: '−1 Oktave (−1200¢)', cents: -1200 },
  { label: '−Quinte (−700¢)', cents: -700 },
  { label: '−Quarte (−500¢)', cents: -500 },
  { label: '−Große Terz (−400¢)', cents: -400 },
  { label: '−Kleine Terz (−300¢)', cents: -300 },
  { label: '−Ganzton (−200¢)', cents: -200 },
  { label: '−Halbton (−100¢)', cents: -100 },
  { label: '+Viertelton (+50¢)', cents: 50 },
  { label: '+Kleine Sekunde (+100¢)', cents: 100 },
  { label: '+Große Sekunde (+200¢)', cents: 200 },
  { label: '+Kleine Terz (+300¢)', cents: 300 },
  { label: '+Große Terz (+400¢)', cents: 400 },
  { label: '+Reine Quarte (+500¢)', cents: 500 },
  { label: '+Tritonus (+600¢)', cents: 600 },
  { label: '+Reine Quinte (+700¢)', cents: 700 },
  { label: '+Kleine Sexte (+800¢)', cents: 800 },
  { label: '+Große Sexte (+900¢)', cents: 900 },
  { label: '+Kleine Septime (+1000¢)', cents: 1000 },
  { label: '+Große Septime (+1100¢)', cents: 1100 },
  { label: '+1 Oktave (+1200¢)', cents: 1200 },
]);

function formatClockHint(deg) {
  const norm = ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
  if (norm === 0) return '0° (12 Uhr)';
  if (norm === 90) return '90° (3 Uhr)';
  if (norm === 180) return '180° (6 Uhr)';
  if (norm === 270) return '270° (9 Uhr)';
  return `${norm}°`;
}

export class TuningPanel {
  constructor(root, state, {
    onSaveCustomDivision,
    onActivateDivision,
    onDeleteCustomDivision,
    onApplyKbm = null,
    onHelicesChange = null,
  }) {
    this.root = root;
    this.state = state;
    this.onSaveCustomDivision = onSaveCustomDivision;
    this.onActivateDivision = onActivateDivision;
    this.onDeleteCustomDivision = onDeleteCustomDivision;
    this.onApplyKbm = onApplyKbm;
    this.onHelicesChange = onHelicesChange;

    this.els = {
      notice: root.querySelector('#tuning-tab-notice'),
      divisionSelect: root.querySelector('#ctrl-tuning-division'),
      startAngle: root.querySelector('#ctrl-start-angle'),
      startAngleVal: root.querySelector('#val-start-angle'),
      btnAddHelix: root.querySelector('#btn-add-helix'),
      helixList: root.querySelector('#helix-list'),
      divName: root.querySelector('#div-name'),
      divKind: root.querySelector('#div-kind'),
      divEdoRow: root.querySelector('#div-edo-row'),
      divEdoSteps: root.querySelector('#div-edo-steps'),
      divCentsRow: root.querySelector('#div-cents-row'),
      divCents: root.querySelector('#div-cents'),
      divLabelsRow: root.querySelector('#div-labels-row'),
      divLabels: root.querySelector('#div-labels'),
      btnSaveDiv: root.querySelector('#btn-save-division'),
      customList: root.querySelector('#custom-division-list'),
      templateBtns: [...root.querySelectorAll('[data-division-template]')],
      scalaExampleBtns: [...root.querySelectorAll('[data-scala-example]')],
      btnImportScl: root.querySelector('#btn-import-scl'),
      inputImportScl: root.querySelector('#input-import-scl'),
      btnImportKbm: root.querySelector('#btn-import-kbm'),
      inputImportKbm: root.querySelector('#input-import-kbm'),
      scalaSclText: root.querySelector('#scala-scl-text'),
      btnApplyScl: root.querySelector('#btn-apply-scl'),
    };

    this._bindEvents();
    this._toggleKindRows();
    this.syncFromState(state);
  }

  _toggleKindRows() {
    const isEdo = this.els.divKind?.value === 'edo';
    if (this.els.divEdoRow) {
      this.els.divEdoRow.hidden = !isEdo;
    }
    if (this.els.divCentsRow) {
      this.els.divCentsRow.hidden = isEdo;
    }
    if (this.els.divLabelsRow) {
      this.els.divLabelsRow.hidden = isEdo;
    }
  }

  setNotice(text, tone = 'info') {
    if (!this.els.notice) {
      return;
    }
    this.els.notice.textContent = text;
    this.els.notice.dataset.tone = tone;
    this.els.notice.hidden = !text;
  }

  _bindEvents() {
    this.els.divisionSelect?.addEventListener('change', () => {
      const nextId = this.els.divisionSelect.value;
      if (nextId) {
        this.onActivateDivision?.(nextId);
      }
    });

    this.els.startAngle?.addEventListener('input', () => {
      const deg = ((Number(this.els.startAngle.value) % 360) + 360) % 360;
      this.state.tuning.startAngleDeg = deg;
      if (this.els.startAngleVal) {
        this.els.startAngleVal.textContent = formatClockHint(deg);
      }
      this.onHelicesChange?.(this.state);
    });

    this.els.btnAddHelix?.addEventListener('click', () => {
      const list = Array.isArray(this.state.tuning.extraHelices) ? this.state.tuning.extraHelices.slice() : [];
      if (list.length >= 5) {
        return;
      }
      list.push({
        id: `h-${Date.now()}-${list.length + 1}`,
        offsetMode: 'interval',
        offsetCents: 700,
        customAngleDeg: null,
      });
      this.state.tuning.extraHelices = list;
      this._renderHelixList();
      this.onHelicesChange?.(this.state);
    });

    this.els.divKind?.addEventListener('change', () => this._toggleKindRows());

    for (const btn of this.els.templateBtns) {
      btn.addEventListener('click', () => {
        const tpl = PRESET_TEMPLATES[btn.dataset.divisionTemplate];
        if (!tpl) {
          return;
        }
        if (this.els.divName) {
          this.els.divName.value = tpl.name;
        }
        if (this.els.divKind) {
          this.els.divKind.value = tpl.kind;
        }
        if (this.els.divEdoSteps) {
          this.els.divEdoSteps.value = String(tpl.edoSteps);
        }
        if (this.els.divCents) {
          this.els.divCents.value = tpl.centsText;
        }
        if (this.els.divLabels) {
          this.els.divLabels.value = tpl.labelsText;
        }
        this._toggleKindRows();
        this.setNotice(`Vorlage "${tpl.name}" geladen — jetzt speichern.`, 'info');
      });
    }

    this.els.btnSaveDiv?.addEventListener('click', () => {
      try {
        const division = parseCustomDivisionInput({
          name: this.els.divName?.value,
          kind: this.els.divKind?.value,
          edoSteps: this.els.divEdoSteps?.value,
          centsText: this.els.divCents?.value,
          labelsText: this.els.divLabels?.value,
        });
        this.onSaveCustomDivision?.(division);
        this.setNotice(`Teilung "${division.name}" gespeichert und aktiviert.`, 'hit');
      } catch (err) {
        this.setNotice(err?.message ?? 'Teilung konnte nicht gespeichert werden.', 'miss');
      }
    });

    for (const btn of this.els.scalaExampleBtns) {
      btn.addEventListener('click', () => {
        const example = SCALA_EXAMPLES[btn.dataset.scalaExample];
        if (!example) {
          return;
        }
        if (this.els.scalaSclText) {
          this.els.scalaSclText.value = example.scl;
        }
        try {
          const division = parseScalaScl(example.scl, { fallbackName: example.name });
          this.onSaveCustomDivision?.(division);
          this.setNotice(`Scala-Beispiel "${division.name}" (${division.cents.length} Stufen) aktiviert.`, 'hit');
        } catch (err) {
          this.setNotice(err?.message ?? 'Scala-Beispiel konnte nicht geladen werden.', 'miss');
        }
      });
    }

    this.els.btnApplyScl?.addEventListener('click', () => {
      try {
        const division = parseScalaScl(this.els.scalaSclText?.value ?? '');
        this.onSaveCustomDivision?.(division);
        this.setNotice(`Scala "${division.name}" (${division.cents.length} Stufen) gespeichert und aktiviert.`, 'hit');
      } catch (err) {
        this.setNotice(err?.message ?? 'Scala (.scl) konnte nicht gelesen werden.', 'miss');
      }
    });

    this.els.btnImportScl?.addEventListener('click', () => {
      this.els.inputImportScl?.click();
    });

    this.els.inputImportScl?.addEventListener('change', async () => {
      const file = this.els.inputImportScl.files?.[0];
      if (!file) {
        return;
      }
      try {
        const text = await file.text();
        if (this.els.scalaSclText) {
          this.els.scalaSclText.value = text;
        }
        const fallbackName = file.name.replace(/\.[^.]+$/, '');
        const division = parseScalaScl(text, { fallbackName });
        this.onSaveCustomDivision?.(division);
        this.setNotice(`Scala-Datei "${division.name}" (${division.cents.length} Stufen) importiert.`, 'hit');
      } catch (err) {
        this.setNotice(`Scala-Import fehlgeschlagen: ${err?.message ?? 'Ungültige Datei'}`, 'miss');
      } finally {
        this.els.inputImportScl.value = '';
      }
    });

    this.els.btnImportKbm?.addEventListener('click', () => {
      this.els.inputImportKbm?.click();
    });

    this.els.inputImportKbm?.addEventListener('change', async () => {
      const file = this.els.inputImportKbm.files?.[0];
      if (!file) {
        return;
      }
      try {
        const text = await file.text();
        const kbm = parseScalaKbm(text);
        this.onApplyKbm?.(kbm);
        this.setNotice(
          `KBM geladen: Referenz MIDI ${kbm.referenceNote} = ${kbm.referenceHz.toFixed(2)} Hz (A4 ≈ ${kbm.derivedA4Hz.toFixed(2)} Hz).`,
          'hit',
        );
      } catch (err) {
        this.setNotice(`KBM-Import fehlgeschlagen: ${err?.message ?? 'Ungültige Datei'}`, 'miss');
      } finally {
        this.els.inputImportKbm.value = '';
      }
    });
  }

  _populateDivisionSelect() {
    const selectEl = this.els.divisionSelect;
    if (!selectEl) {
      return;
    }
    selectEl.replaceChildren();
    for (const preset of Object.values(PRESET_DIVISIONS)) {
      const opt = document.createElement('option');
      opt.value = preset.id;
      opt.textContent = preset.name;
      selectEl.appendChild(opt);
    }

    const custom = Array.isArray(this.state.tuning.customDivisions) ? this.state.tuning.customDivisions : [];
    if (custom.length > 0) {
      const group = document.createElement('optgroup');
      group.label = 'Eigene Teilungen';
      for (const div of custom) {
        const opt = document.createElement('option');
        opt.value = div.id;
        opt.textContent = div.name;
        group.appendChild(opt);
      }
      selectEl.appendChild(group);
    }

    const otOpt = document.createElement('option');
    otOpt.value = OVERTONE_DIVISION_ID;
    otOpt.textContent = 'Naturtöne (Obertöne)';
    selectEl.appendChild(otOpt);

    selectEl.value = this.state.tuning.divisionId;
  }

  _renderHelixList() {
    const listEl = this.els.helixList;
    if (!listEl) {
      return;
    }

    const extras = Array.isArray(this.state.tuning.extraHelices) ? this.state.tuning.extraHelices : [];
    if (this.els.btnAddHelix) {
      this.els.btnAddHelix.disabled = extras.length >= 5;
    }

    listEl.replaceChildren();
    if (extras.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-note';
      empty.textContent = 'Aktuell nur 1 Helix aktiv.';
      listEl.appendChild(empty);
      return;
    }

    const configs = resolveHelixConfigs(this.state.tuning);
    for (let i = 0; i < extras.length; i += 1) {
      const item = extras[i];
      const cfg = configs[i + 1];

      const li = document.createElement('li');
      li.className = 'helix-row';

      const head = document.createElement('div');
      head.className = 'helix-row-head';

      const title = document.createElement('div');
      title.className = 'helix-title';
      const swatch = document.createElement('span');
      swatch.className = 'helix-swatch';
      swatch.style.backgroundColor = cfg.color;
      const name = document.createElement('strong');
      name.textContent = `Helix ${i + 2}`;
      const badge = document.createElement('span');
      badge.className = 'pill';
      const cumSign = cfg.cumulativeOffsetCents >= 0 ? '+' : '';
      badge.textContent = `Σ ${cumSign}${Math.round(cfg.cumulativeOffsetCents)}¢`;
      title.append(swatch, name, badge);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-compact btn-danger';
      removeBtn.textContent = '✕';
      removeBtn.setAttribute('aria-label', `Helix ${i + 2} entfernen`);
      removeBtn.addEventListener('click', () => {
        this.state.tuning.extraHelices.splice(i, 1);
        this._renderHelixList();
        this.onHelicesChange?.(this.state);
      });

      head.append(title, removeBtn);

      const controls = document.createElement('div');
      controls.className = 'helix-row-controls';

      const modeLabel = document.createElement('label');
      modeLabel.className = 'field';
      const modeSpan = document.createElement('span');
      modeSpan.textContent = 'Abstand';
      const modeSelect = document.createElement('select');
      for (const [val, txt] of [['interval', 'Intervall'], ['cents', 'Cent']]) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = txt;
        modeSelect.appendChild(opt);
      }
      modeSelect.value = item.offsetMode === 'cents' ? 'cents' : 'interval';
      modeSelect.addEventListener('change', () => {
        item.offsetMode = modeSelect.value;
        this._renderHelixList();
        this.onHelicesChange?.(this.state);
      });
      modeLabel.append(modeSpan, modeSelect);
      controls.appendChild(modeLabel);

      if (item.offsetMode === 'cents') {
        const centsLabel = document.createElement('label');
        centsLabel.className = 'field';
        const centsSpan = document.createElement('span');
        centsSpan.textContent = 'Cent zur vorh.';
        const centsInput = document.createElement('input');
        centsInput.type = 'number';
        centsInput.min = '-2400';
        centsInput.max = '2400';
        centsInput.step = '1';
        centsInput.value = String(item.offsetCents);
        centsInput.addEventListener('change', () => {
          const val = Number(centsInput.value);
          if (Number.isFinite(val)) {
            item.offsetCents = Math.round(Math.min(2400, Math.max(-2400, val)));
            this._renderHelixList();
            this.onHelicesChange?.(this.state);
          }
        });
        centsLabel.append(centsSpan, centsInput);
        controls.appendChild(centsLabel);
      } else {
        const ivLabel = document.createElement('label');
        ivLabel.className = 'field';
        const ivSpan = document.createElement('span');
        ivSpan.textContent = 'Intervall zur vorh.';
        const ivSelect = document.createElement('select');
        let matched = false;
        for (const optDef of INTERVAL_OFFSET_OPTIONS) {
          const opt = document.createElement('option');
          opt.value = String(optDef.cents);
          opt.textContent = optDef.label;
          if (Math.abs(item.offsetCents - optDef.cents) < 0.5) {
            matched = true;
          }
          ivSelect.appendChild(opt);
        }
        if (!matched) {
          const customOpt = document.createElement('option');
          customOpt.value = String(item.offsetCents);
          customOpt.textContent = `${item.offsetCents >= 0 ? '+' : ''}${Math.round(item.offsetCents)}¢ (eigen)`;
          ivSelect.appendChild(customOpt);
        }
        ivSelect.value = String(item.offsetCents);
        ivSelect.addEventListener('change', () => {
          item.offsetCents = Number(ivSelect.value);
          this._renderHelixList();
          this.onHelicesChange?.(this.state);
        });
        ivLabel.append(ivSpan, ivSelect);
        controls.appendChild(ivLabel);
      }

      const angleLabel = document.createElement('label');
      angleLabel.className = 'field';
      const angleSpan = document.createElement('span');
      angleSpan.textContent = cfg.isCustomAngle
        ? `Winkel (${Math.round(cfg.startAngleDeg)}°)`
        : `Winkel (Auto ${Math.round(cfg.autoAngleDeg)}°)`;
      const angleInput = document.createElement('input');
      angleInput.type = 'number';
      angleInput.min = '0';
      angleInput.max = '360';
      angleInput.step = '1';
      angleInput.value = String(Math.round(cfg.startAngleDeg));
      angleInput.addEventListener('change', () => {
        const val = Number(angleInput.value);
        if (Number.isFinite(val)) {
          item.customAngleDeg = ((val % 360) + 360) % 360;
          this._renderHelixList();
          this.onHelicesChange?.(this.state);
        }
      });
      angleLabel.append(angleSpan, angleInput);
      controls.appendChild(angleLabel);

      if (cfg.isCustomAngle) {
        const autoBtn = document.createElement('button');
        autoBtn.type = 'button';
        autoBtn.className = 'btn btn-compact';
        autoBtn.textContent = 'Auto';
        autoBtn.title = `Zurück auf gleichverteilten Winkel (${Math.round(cfg.autoAngleDeg)}°)`;
        autoBtn.addEventListener('click', () => {
          item.customAngleDeg = null;
          this._renderHelixList();
          this.onHelicesChange?.(this.state);
        });
        controls.appendChild(autoBtn);
      }

      li.append(head, controls);
      listEl.appendChild(li);
    }
  }

  _renderCustomDivisions() {
    const list = this.els.customList;
    if (!list) {
      return;
    }

    const custom = Array.isArray(this.state.tuning.customDivisions) ? this.state.tuning.customDivisions : [];
    list.replaceChildren();

    if (custom.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-note';
      empty.textContent = 'Noch keine eigenen Teilungen angelegt.';
      list.appendChild(empty);
      return;
    }

    for (const div of custom) {
      const li = document.createElement('li');
      li.className = 'list-row';

      const info = document.createElement('div');
      info.className = 'list-info';
      const title = document.createElement('strong');
      title.textContent = div.name;
      const meta = document.createElement('span');
      meta.textContent = `${div.cents.length} Schritte` + (this.state.tuning.divisionId === div.id ? ' · aktiv' : '');
      info.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'control-row';

      const activateBtn = document.createElement('button');
      activateBtn.type = 'button';
      activateBtn.className = 'btn btn-compact';
      activateBtn.textContent = this.state.tuning.divisionId === div.id ? 'Aktiv' : 'Aktivieren';
      activateBtn.disabled = this.state.tuning.divisionId === div.id;
      activateBtn.addEventListener('click', () => {
        this.onActivateDivision?.(div.id);
      });

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'btn btn-compact btn-danger';
      deleteBtn.textContent = 'Löschen';
      deleteBtn.addEventListener('click', () => {
        this.onDeleteCustomDivision?.(div.id);
        this.setNotice(`Teilung "${div.name}" gelöscht.`, 'info');
      });

      actions.append(activateBtn, deleteBtn);
      li.append(info, actions);
      list.appendChild(li);
    }
  }

  syncFromState(nextState) {
    this.state = nextState;
    if (this.els.startAngle) {
      this.els.startAngle.value = String(Math.round(this.state.tuning.startAngleDeg ?? 0));
    }
    if (this.els.startAngleVal) {
      this.els.startAngleVal.textContent = formatClockHint(this.state.tuning.startAngleDeg ?? 0);
    }
    this._populateDivisionSelect();
    this._renderHelixList();
    this._renderCustomDivisions();
  }
}
