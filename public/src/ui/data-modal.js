import { parseImportEnvelope, serializeExportEnvelope } from '../core/state.js';
import { parseCustomDivisionInput } from '../storage/persistence.js';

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

export class DataModal {
  constructor(dialogEl, state, {
    onSaveCustomDivision,
    onActivateDivision,
    onDeleteCustomDivision,
    onImportState,
    onClearHistory,
    onResetAll,
  }) {
    this.dialogEl = dialogEl;
    this.state = state;
    this.onSaveCustomDivision = onSaveCustomDivision;
    this.onActivateDivision = onActivateDivision;
    this.onDeleteCustomDivision = onDeleteCustomDivision;
    this.onImportState = onImportState;
    this.onClearHistory = onClearHistory;
    this.onResetAll = onResetAll;

    this.els = {
      btnClose: dialogEl.querySelector('#btn-close-data-modal'),
      notice: dialogEl.querySelector('#data-modal-notice'),

      divName: dialogEl.querySelector('#div-name'),
      divKind: dialogEl.querySelector('#div-kind'),
      divEdoRow: dialogEl.querySelector('#div-edo-row'),
      divEdoSteps: dialogEl.querySelector('#div-edo-steps'),
      divCentsRow: dialogEl.querySelector('#div-cents-row'),
      divCents: dialogEl.querySelector('#div-cents'),
      divLabelsRow: dialogEl.querySelector('#div-labels-row'),
      divLabels: dialogEl.querySelector('#div-labels'),
      btnSaveDiv: dialogEl.querySelector('#btn-save-division'),
      customList: dialogEl.querySelector('#custom-division-list'),
      templateBtns: [...dialogEl.querySelectorAll('[data-division-template]')],

      btnExport: dialogEl.querySelector('#btn-export-json'),
      btnImport: dialogEl.querySelector('#btn-import-json'),
      importInput: dialogEl.querySelector('#input-import-json'),
      btnResetAll: dialogEl.querySelector('#btn-reset-all'),

      historySummary: dialogEl.querySelector('#history-summary'),
      historyList: dialogEl.querySelector('#history-list'),
      btnClearHistory: dialogEl.querySelector('#btn-clear-history'),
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

  open() {
    this.syncFromState(this.state);
    this.setNotice('');
    if (typeof this.dialogEl.showModal === 'function') {
      if (!this.dialogEl.open) {
        this.dialogEl.showModal();
      }
    } else {
      this.dialogEl.setAttribute('open', '');
    }
  }

  close() {
    if (typeof this.dialogEl.close === 'function' && this.dialogEl.open) {
      this.dialogEl.close();
    } else {
      this.dialogEl.removeAttribute('open');
    }
  }

  _bindEvents() {
    this.els.btnClose?.addEventListener('click', () => this.close());
    this.dialogEl.addEventListener('click', (event) => {
      if (event.target === this.dialogEl) {
        this.close();
      }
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

    this.els.btnExport?.addEventListener('click', () => {
      try {
        const json = serializeExportEnvelope(this.state);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const dateStamp = new Date().toISOString().slice(0, 10);
        const link = document.createElement('a');
        link.href = url;
        link.download = `helixear-export-${dateStamp}.json`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.setNotice('JSON-Export heruntergeladen.', 'hit');
      } catch (err) {
        this.setNotice(err?.message ?? 'JSON-Export fehlgeschlagen.', 'miss');
      }
    });

    this.els.btnImport?.addEventListener('click', () => {
      this.els.importInput?.click();
    });

    this.els.importInput?.addEventListener('change', async () => {
      const file = this.els.importInput.files?.[0];
      if (!file) {
        return;
      }
      try {
        const text = await file.text();
        const imported = parseImportEnvelope(text);
        this.onImportState?.(imported.state);
        this.setNotice(`Import erfolgreich (Schema v${imported.schemaVersion}).`, 'hit');
      } catch (err) {
        this.setNotice(`Import fehlgeschlagen: ${err?.message ?? 'Unbekannter Fehler'}`, 'miss');
      } finally {
        this.els.importInput.value = '';
      }
    });

    this.els.btnClearHistory?.addEventListener('click', () => {
      this.onClearHistory?.();
      this.setNotice('Ergebnis-Historie geleert.', 'info');
    });

    this.els.btnResetAll?.addEventListener('click', () => {
      this.onResetAll?.();
      this.setNotice('Alle lokalen Daten wurden auf Werkseinstellungen zurückgesetzt.', 'info');
    });
  }

  syncFromState(nextState) {
    this.state = nextState;
    this._renderCustomDivisions();
    this._renderHistory();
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

  _renderHistory() {
    const results = Array.isArray(this.state.results) ? this.state.results : [];

    if (this.els.historySummary) {
      const total = results.length;
      const hits = results.filter((r) => r.isHit).length;
      const avg = total > 0
        ? (results.reduce((sum, r) => sum + (Number(r.score) || 0), 0) / total).toFixed(2)
        : '—';
      const hitPct = total > 0 ? Math.round((hits / total) * 100) : 0;
      this.els.historySummary.textContent = `${total} Ergebnisse · Trefferquote: ${hits}/${total} (${hitPct}%) · Ø Score: ${avg}`;
    }

    const list = this.els.historyList;
    if (!list) {
      return;
    }
    list.replaceChildren();

    if (results.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-note';
      empty.textContent = 'Noch keine Trainings-Ergebnisse gespeichert.';
      list.appendChild(empty);
      return;
    }

    const recent = results.slice(-12).reverse();
    for (const item of recent) {
      const li = document.createElement('li');
      li.className = 'list-row history-row';

      const score = Number(item.score) || 0;
      const scoreStr = `${score >= 0 ? '+' : ''}${score.toFixed(2)}`;
      const errStr = Number.isFinite(Number(item.absErrorCents)) ? `${Number(item.absErrorCents).toFixed(1)}¢` : '—';

      const left = document.createElement('span');
      left.textContent = `${item.mode ?? 'training'} · ${item.divisionId ?? '12-tet'}`;

      const right = document.createElement('span');
      right.className = item.isHit ? 'tone-hit' : 'tone-miss';
      right.textContent = `${scoreStr} (Δ ${errStr})`;

      li.append(left, right);
      list.appendChild(li);
    }
  }
}
