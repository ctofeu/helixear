import { buildShareUrl, decodeSharePayload } from '../storage/share-codec.js';
import { encodeQrMatrix, renderQrSvg } from './qr-encoder.js';

export class ShareModal {
  constructor(dialogEl, { getState, onImportState }) {
    this.dialogEl = dialogEl;
    this.getState = getState;
    this.onImportState = onImportState;

    this._lastSvg = '';
    this._lastUrl = '';
    this._scanStream = null;
    this._scanRafId = null;

    this.els = {
      btnClose: dialogEl.querySelector('#btn-close-share-modal'),
      notice: dialogEl.querySelector('#share-modal-notice'),
      qrPreview: dialogEl.querySelector('#share-qr-preview'),
      qrMeta: dialogEl.querySelector('#share-qr-meta'),
      shareUrlInput: dialogEl.querySelector('#share-url-output'),
      btnCopy: dialogEl.querySelector('#btn-share-copy'),
      btnDownloadSvg: dialogEl.querySelector('#btn-share-download-svg'),
      btnNativeShare: dialogEl.querySelector('#btn-share-native'),
      importInput: dialogEl.querySelector('#share-import-input'),
      btnImport: dialogEl.querySelector('#btn-share-import'),
      btnScan: dialogEl.querySelector('#btn-share-scan'),
      scanHint: dialogEl.querySelector('#share-scan-hint'),
      scanWrap: dialogEl.querySelector('#share-scan-wrap'),
      scanVideo: dialogEl.querySelector('#share-scan-video'),
      btnScanStop: dialogEl.querySelector('#btn-share-scan-stop'),
    };

    this._bindEvents();
  }

  setNotice(text, tone = 'info') {
    if (!this.els.notice) {
      return;
    }
    this.els.notice.textContent = text;
    this.els.notice.dataset.tone = tone;
    this.els.notice.hidden = !text;
  }

  refresh() {
    const state = this.getState();
    try {
      const url = buildShareUrl(state, window.location.href);
      const matrix = encodeQrMatrix(url);
      const svg = renderQrSvg(url);

      this._lastUrl = url;
      this._lastSvg = svg;

      if (this.els.shareUrlInput) {
        this.els.shareUrlInput.value = url;
      }
      if (this.els.qrPreview) {
        // Eigenes lokal generiertes QR-SVG rendern
        this.els.qrPreview.innerHTML = svg;
      }
      if (this.els.qrMeta) {
        this.els.qrMeta.textContent = `QR-Code Version ${matrix.version} (${matrix.size}×${matrix.size}) · ${url.length} Zeichen`;
      }
    } catch (err) {
      this._lastUrl = '';
      this._lastSvg = '';
      if (this.els.qrPreview) {
        this.els.qrPreview.textContent = '';
      }
      this.setNotice(err?.message ?? 'QR-Code konnte nicht erzeugt werden.', 'miss');
    }

    if (this.els.btnNativeShare) {
      this.els.btnNativeShare.hidden = typeof navigator.share !== 'function';
    }

    const canScan = typeof globalThis.BarcodeDetector === 'function' && Boolean(navigator.mediaDevices?.getUserMedia);
    if (this.els.btnScan) {
      this.els.btnScan.hidden = !canScan;
    }
    if (this.els.scanHint) {
      this.els.scanHint.textContent = canScan
        ? 'Du kannst einen QR-Code direkt mit der Kamera scannen oder einen Link einfügen.'
        : 'Tipp: Die normale Smartphone-Kamera öffnet den QR-Code direkt als Link (im Browser unterstützt dieses Gerät keinen In-App-Scanner).';
    }
  }

  open() {
    this.setNotice('');
    this.refresh();
    if (typeof this.dialogEl.showModal === 'function') {
      if (!this.dialogEl.open) {
        this.dialogEl.showModal();
      }
    } else {
      this.dialogEl.setAttribute('open', '');
    }
  }

  close() {
    this.stopScan();
    if (typeof this.dialogEl.close === 'function' && this.dialogEl.open) {
      this.dialogEl.close();
    } else {
      this.dialogEl.removeAttribute('open');
    }
  }

  async startScan() {
    if (this._scanStream || typeof globalThis.BarcodeDetector !== 'function') {
      return;
    }
    try {
      const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      this._scanStream = stream;
      if (this.els.scanVideo) {
        this.els.scanVideo.srcObject = stream;
        await this.els.scanVideo.play();
      }
      if (this.els.scanWrap) {
        this.els.scanWrap.hidden = false;
      }
      this.setNotice('Kamera aktiv — QR-Code vor die Linse halten.', 'info');

      const loop = async () => {
        if (!this._scanStream || !this.els.scanVideo) {
          return;
        }
        try {
          const hits = await detector.detect(this.els.scanVideo);
          if (hits.length > 0 && hits[0].rawValue) {
            this.stopScan();
            if (this.els.importInput) {
              this.els.importInput.value = hits[0].rawValue;
            }
            this._handleImport(hits[0].rawValue);
            return;
          }
        } catch {
          // Einzelnen Frame-Fehler ignorieren
        }
        this._scanRafId = requestAnimationFrame(loop);
      };
      this._scanRafId = requestAnimationFrame(loop);
    } catch (err) {
      this.stopScan();
      this.setNotice(`Kamera-Scan fehlgeschlagen: ${err?.message ?? 'Keine Berechtigung'}`, 'miss');
    }
  }

  stopScan() {
    if (this._scanRafId !== null) {
      cancelAnimationFrame(this._scanRafId);
      this._scanRafId = null;
    }
    if (this._scanStream) {
      for (const track of this._scanStream.getTracks()) {
        track.stop();
      }
      this._scanStream = null;
    }
    if (this.els.scanVideo) {
      this.els.scanVideo.srcObject = null;
    }
    if (this.els.scanWrap) {
      this.els.scanWrap.hidden = true;
    }
  }

  _handleImport(rawInput) {
    try {
      const currentResults = this.getState().results ?? [];
      const decoded = decodeSharePayload(rawInput, { currentResults });
      this.onImportState?.(decoded.state, decoded.summary);
      this.refresh();
      this.setNotice(`Konfiguration importiert (${decoded.summary}).`, 'hit');
    } catch (err) {
      this.setNotice(`Import fehlgeschlagen: ${err?.message ?? 'Ungültiger Code'}`, 'miss');
    }
  }

  _bindEvents() {
    this.els.btnClose?.addEventListener('click', () => this.close());
    this.dialogEl.addEventListener('close', () => this.stopScan());
    this.dialogEl.addEventListener('click', (event) => {
      if (event.target === this.dialogEl) {
        this.close();
      }
    });

    this.els.btnCopy?.addEventListener('click', async () => {
      if (!this._lastUrl) {
        return;
      }
      try {
        await navigator.clipboard.writeText(this._lastUrl);
        this.setNotice('Share-Link in die Zwischenablage kopiert.', 'hit');
      } catch {
        this.els.shareUrlInput?.select();
        this.setNotice('Link markiert — bitte mit Strg+C / Kopieren übernehmen.', 'info');
      }
    });

    this.els.btnDownloadSvg?.addEventListener('click', () => {
      if (!this._lastSvg) {
        return;
      }
      const blob = new Blob([this._lastSvg], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'helixear-share-qr.svg';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      this.setNotice('QR-Code als SVG gespeichert.', 'hit');
    });

    this.els.btnNativeShare?.addEventListener('click', async () => {
      if (!this._lastUrl || typeof navigator.share !== 'function') {
        return;
      }
      try {
        await navigator.share({
          title: 'HelixEar Konfiguration',
          text: 'HelixEar Sound-, Tuning- & Trainings-Konfiguration',
          url: this._lastUrl,
        });
      } catch {
        // Nutzer hat Teilen abgebrochen
      }
    });

    this.els.btnImport?.addEventListener('click', () => {
      this._handleImport(this.els.importInput?.value ?? '');
    });

    this.els.btnScan?.addEventListener('click', () => {
      void this.startScan();
    });
    this.els.btnScanStop?.addEventListener('click', () => {
      this.stopScan();
    });
  }
}
