export const SAMPLE_CATALOG = Object.freeze([
  Object.freeze({
    id: 'piano',
    name: 'Klavier (C4, MIT)',
    url: './samples/piano-c4.wav',
    baseCents: 4800,
    loop: false,
    loopStartSec: 0,
    loopEndSec: 0,
  }),
  Object.freeze({
    id: 'strings',
    name: 'Streicher-Ensemble (C4, MIT)',
    url: './samples/strings-c4.wav',
    baseCents: 4800,
    loop: true,
    loopStartSec: 0.35,
    loopEndSec: 1.75,
  }),
  Object.freeze({
    id: 'marimba',
    name: 'Marimba (C4, MIT)',
    url: './samples/marimba-c4.wav',
    baseCents: 4800,
    loop: false,
    loopStartSec: 0,
    loopEndSec: 0,
  }),
  Object.freeze({
    id: 'nylon',
    name: 'Nylonsaite (C4, MIT)',
    url: './samples/nylon-c4.wav',
    baseCents: 4800,
    loop: false,
    loopStartSec: 0,
    loopEndSec: 0,
  }),
]);

export class SampleBank {
  constructor({ fetchFn = null } = {}) {
    this._fetchFn = fetchFn;
    this._entries = new Map();
    this._loading = new Map();
  }

  getEntry(sampleId) {
    return this._entries.get(sampleId) ?? null;
  }

  hasLoaded(sampleId) {
    return Boolean(this._entries.get(sampleId)?.buffer);
  }

  async load(ctx, sampleId) {
    if (!ctx || typeof ctx.decodeAudioData !== 'function') {
      return null;
    }
    if (this._entries.has(sampleId)) {
      return this._entries.get(sampleId);
    }
    if (this._loading.has(sampleId)) {
      return this._loading.get(sampleId);
    }
    const meta = SAMPLE_CATALOG.find((item) => item.id === sampleId);
    if (!meta) {
      return null;
    }

    const fetcher = this._fetchFn ?? ((url) => fetch(url));
    const promise = (async () => {
      try {
        const resp = await fetcher(meta.url);
        if (!resp || !resp.ok) {
          throw new Error(`Sample konnte nicht geladen werden (${meta.url}).`);
        }
        const arrayBuf = await resp.arrayBuffer();
        const buffer = await ctx.decodeAudioData(arrayBuf.slice(0));
        const entry = { ...meta, buffer };
        this._entries.set(sampleId, entry);
        return entry;
      } finally {
        this._loading.delete(sampleId);
      }
    })();

    this._loading.set(sampleId, promise);
    return promise;
  }

  async loadCustomFile(ctx, file, { baseCents = 4800 } = {}) {
    if (!ctx || typeof ctx.decodeAudioData !== 'function') {
      throw new Error('AudioContext nicht bereit.');
    }
    if (!file || typeof file.arrayBuffer !== 'function') {
      throw new Error('Ungültige Audiodatei.');
    }
    const arrayBuf = await file.arrayBuffer();
    const buffer = await ctx.decodeAudioData(arrayBuf.slice(0));
    const entry = {
      id: 'custom',
      name: file.name || 'Eigenes Sample',
      url: '',
      baseCents,
      loop: false,
      loopStartSec: 0,
      loopEndSec: 0,
      buffer,
    };
    this._entries.set('custom', entry);
    return entry;
  }
}
