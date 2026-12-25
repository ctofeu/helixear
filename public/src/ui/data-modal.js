import { parseImportEnvelope, serializeExportEnvelope } from '../core/state.js';

export class DataModal {
  constructor(dialogEl, state, {
    onImportState,
    onClearHistory,
    onResetAll,
  }) {
    this.dialogEl = dialogEl;
    this.state = state;
    this.onImportState = onImportState;
    this.onClearHistory = onClearHistory;
    this.onResetAll = onResetAll;

    this.els = {
      btnClose: dialogEl.querySelector('#btn-close-data-modal'),
      notice: dialogEl.querySelector('#data-modal-notice'),

      btnExport: dialogEl.querySelector('#btn-export-json'),
      btnImport: dialogEl.querySelector('#btn-import-json'),
      importInput: dialogEl.querySelector('#input-import-json'),
      btnResetAll: dialogEl.querySelector('#btn-reset-all'),

      historySummary: dialogEl.querySelector('#history-summary'),
      historyList: dialogEl.querySelector('#history-list'),
      btnClearHistory: dialogEl.querySelector('#btn-clear-history'),
    };

    this._bindEvents();
    this.syncFromState(state);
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
    this._renderHistory();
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
      const itemLabel = item.itemKey && item.itemKey !== item.mode ? ` · ${item.itemKey}` : '';
      left.textContent = `${item.mode ?? 'training'}${itemLabel} · ${item.divisionId ?? '12-tet'}`;

      const right = document.createElement('span');
      right.className = item.isHit ? 'tone-hit' : 'tone-miss';
      right.textContent = `${scoreStr} (Δ ${errStr})`;

      li.append(left, right);
      list.appendChild(li);
    }
  }
}
