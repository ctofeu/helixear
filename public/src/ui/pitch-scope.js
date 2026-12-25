import { PRESET_DIVISIONS, findNearestNode } from '../core/tuning.js';
import {
  PitchHistoryBuffer,
  computeLiveDeviation,
  computeScopeViewport,
  mapSampleToScopeCoords,
} from './pitch-scope-math.js';

const VOICE_COLORS = [
  '#4ecdc4',
  '#818cf8',
  '#fb7185',
  '#34d399',
  '#f59e0b',
  '#38bdf8',
];

const GAP_BREAK_MS = 120;
const PADDING = { top: 14, right: 14, bottom: 20, left: 52 };

export class PitchScope {
  constructor(canvas, { windowMs = 4000 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.buffer = new PitchHistoryBuffer({ windowMs, maxSamples: 600 });

    this.width = 420;
    this.height = 196;
    this._lastDpr = 1;

    this.options = {
      showReferenceLine: true,
      explicitReferenceCents: null,
      division: PRESET_DIVISIONS['12-tet'],
      tuning: { a4Hz: 440, microOffsetCents: 0 },
      neutralityCents: 100,
    };

    this._voiceColorMap = new Map();
    this._nextColorIndex = 0;
    this._resizeObserver = null;

    this._handleResize();
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(() => this._handleResize());
      this._resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    } else {
      window.addEventListener('resize', this._boundResize = () => this._handleResize());
    }
  }

  _handleResize() {
    const parent = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(200, Math.round(parent.clientWidth || 420));
    const height = Math.max(120, Math.round(parent.clientHeight || 196));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (this.canvas.width === targetW && this.canvas.height === targetH && this._lastDpr === dpr) {
      return;
    }

    this._lastDpr = dpr;
    this.width = width;
    this.height = height;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    this.render();
  }

  _colorForVoice(voiceId) {
    if (!this._voiceColorMap.has(voiceId)) {
      const color = VOICE_COLORS[this._nextColorIndex % VOICE_COLORS.length];
      this._nextColorIndex += 1;
      this._voiceColorMap.set(voiceId, color);
    }
    return this._voiceColorMap.get(voiceId);
  }

  setOptions(partial) {
    this.options = { ...this.options, ...partial };
    this.render();
  }

  forceResize() {
    this._handleResize();
  }

  pushTelemetry(telemetry, nowMs = performance.now()) {
    const voices = telemetry?.voices ?? [];
    this.buffer.pushSample(nowMs, voices);
    this.render(nowMs);
  }

  getLiveReadout(telemetry) {
    const activeVoice = telemetry?.voices?.[0] ?? null;
    if (!activeVoice) {
      return null;
    }
    return computeLiveDeviation({
      activeVoice,
      explicitReferenceCents: this.options.explicitReferenceCents,
      division: this.options.division,
    });
  }

  clear() {
    this.buffer.clear();
    this._voiceColorMap.clear();
    this._nextColorIndex = 0;
    this.render();
  }

  _resolveReferenceCents(samples) {
    if (Number.isFinite(this.options.explicitReferenceCents)) {
      return this.options.explicitReferenceCents;
    }
    for (let i = samples.length - 1; i >= 0; i -= 1) {
      const voice = samples[i].voices[0];
      if (voice && Number.isFinite(voice.targetCents)) {
        return voice.targetCents;
      }
    }
    return null;
  }

  render(nowMs = performance.now()) {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const { width, height } = this;
    ctx.clearRect(0, 0, width, height);

    const samples = this.buffer.getSamples(nowMs);
    const referenceCents = this._resolveReferenceCents(samples);
    const viewport = computeScopeViewport({
      samples,
      referenceCents: this.options.showReferenceLine ? referenceCents : null,
      minSpanCents: 240,
      paddingCents: 40,
    });

    const plotLeft = PADDING.left;
    const plotRight = width - PADDING.right;
    const plotTop = PADDING.top;
    const plotBottom = height - PADDING.bottom;

    // 1. Horizontales Cent-Gitter
    const stepCents = viewport.spanCents > 900 ? 200 : viewport.spanCents > 420 ? 100 : 50;
    const firstGrid = Math.ceil(viewport.minCents / stepCents) * stepCents;

    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let c = firstGrid; c <= viewport.maxCents; c += stepCents) {
      const { y } = mapSampleToScopeCoords({
        timeMs: nowMs,
        cents: c,
        nowMs,
        windowMs: this.buffer.windowMs,
        width,
        height,
        minCents: viewport.minCents,
        maxCents: viewport.maxCents,
        padding: PADDING,
      });

      ctx.beginPath();
      ctx.moveTo(plotLeft, y);
      ctx.lineTo(plotRight, y);
      ctx.strokeStyle = c % 1200 === 0 ? 'rgba(78, 205, 196, 0.22)' : 'rgba(147, 163, 186, 0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();

      const nearest = findNearestNode(c, this.options.division);
      const isExactNode = Math.abs(nearest.deltaCents) < 1;
      ctx.fillStyle = isExactNode ? 'rgba(230, 237, 247, 0.72)' : 'rgba(147, 163, 186, 0.55)';
      ctx.fillText(isExactNode ? `${nearest.label}${nearest.octave}` : `${Math.round(c)}¢`, plotLeft - 6, y);
    }

    // 2. Optionale Ziel-Referenzlinie + Neutralitätsband
    if (this.options.showReferenceLine && Number.isFinite(referenceCents)) {
      const tol = Math.max(5, Number(this.options.neutralityCents) || 100);
      const yTop = mapSampleToScopeCoords({
        timeMs: nowMs,
        cents: Math.min(viewport.maxCents, referenceCents + tol),
        nowMs,
        windowMs: this.buffer.windowMs,
        width,
        height,
        minCents: viewport.minCents,
        maxCents: viewport.maxCents,
        padding: PADDING,
      }).y;
      const yBot = mapSampleToScopeCoords({
        timeMs: nowMs,
        cents: Math.max(viewport.minCents, referenceCents - tol),
        nowMs,
        windowMs: this.buffer.windowMs,
        width,
        height,
        minCents: viewport.minCents,
        maxCents: viewport.maxCents,
        padding: PADDING,
      }).y;

      ctx.fillStyle = 'rgba(251, 191, 36, 0.06)';
      ctx.fillRect(plotLeft, yTop, Math.max(0, plotRight - plotLeft), Math.max(0, yBot - yTop));

      const yRef = mapSampleToScopeCoords({
        timeMs: nowMs,
        cents: referenceCents,
        nowMs,
        windowMs: this.buffer.windowMs,
        width,
        height,
        minCents: viewport.minCents,
        maxCents: viewport.maxCents,
        padding: PADDING,
      }).y;

      ctx.beginPath();
      ctx.moveTo(plotLeft, yRef);
      ctx.lineTo(plotRight, yRef);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.setLineDash([]);

      const refNode = findNearestNode(referenceCents, this.options.division);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#fbbf24';
      ctx.fillText(`Ziel: ${refNode.label}${refNode.octave}`, plotLeft + 6, Math.max(plotTop + 8, yRef - 9));
    }

    // 3. Echtzeit-Frequenzkurven je Stimme
    const tracks = new Map();
    for (const sample of samples) {
      for (const voice of sample.voices) {
        if (!Number.isFinite(voice.realCents)) {
          continue;
        }
        if (!tracks.has(voice.id)) {
          tracks.set(voice.id, []);
        }
        tracks.get(voice.id).push({ timeMs: sample.timeMs, realCents: voice.realCents });
      }
    }

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [voiceId, points] of tracks.entries()) {
      if (points.length === 0) {
        continue;
      }
      const color = this._colorForVoice(voiceId);
      ctx.beginPath();
      let prevTime = null;

      for (const pt of points) {
        const { x, y } = mapSampleToScopeCoords({
          timeMs: pt.timeMs,
          cents: pt.realCents,
          nowMs,
          windowMs: this.buffer.windowMs,
          width,
          height,
          minCents: viewport.minCents,
          maxCents: viewport.maxCents,
          padding: PADDING,
        });

        if (prevTime === null || pt.timeMs - prevTime > GAP_BREAK_MS) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        prevTime = pt.timeMs;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Live-Punkt am rechten Ende
      const last = points[points.length - 1];
      if (nowMs - last.timeMs < 200) {
        const { x, y } = mapSampleToScopeCoords({
          timeMs: last.timeMs,
          cents: last.realCents,
          nowMs,
          windowMs: this.buffer.windowMs,
          width,
          height,
          minCents: viewport.minCents,
          maxCents: viewport.maxCents,
          padding: PADDING,
        });
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }

    // 4. Zeitachsen-Hinweis unten
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(147, 163, 186, 0.55)';
    ctx.fillText('jetzt', plotRight, height - 8);
    ctx.textAlign = 'left';
    ctx.fillText(`-${(this.buffer.windowMs / 1000).toFixed(0)} s`, plotLeft, height - 8);

    if (tracks.size === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(147, 163, 186, 0.5)';
      ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(
        'Spiele einen Ton, um die Real-Pitch-Kurve live zu sehen',
        (plotLeft + plotRight) / 2,
        (plotTop + plotBottom) / 2,
      );
    }
  }

  destroy() {
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._boundResize) {
      window.removeEventListener('resize', this._boundResize);
      this._boundResize = null;
    }
  }
}
