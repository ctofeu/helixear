import { CENTS_PER_OCTAVE } from '../core/tuning.js';
import {
  buildSpiralNodes,
  centsToSpiralPoint,
  computeSpiralLayout,
} from './spiral-geometry.js';

const DEFAULT_MIN_OCTAVE = 2;
const DEFAULT_MAX_OCTAVE = 6;
const MAX_TRAIL_POINTS = 280;

export class SpiralCanvas {
  constructor(canvas, { minOctave = DEFAULT_MIN_OCTAVE, maxOctave = DEFAULT_MAX_OCTAVE } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minOctave = minOctave;
    this.maxOctave = maxOctave;

    this.state = null;
    this.division = null;
    this.layout = computeSpiralLayout({
      width: 420,
      height: 420,
      minOctave: this.minOctave,
      maxOctave: this.maxOctave,
      turnsPerOctave: 1,
    });

    this.activeVoices = new Map();
    this.targetCentsList = [];
    this.revealedCentsList = [];
    this.anchorCents = null;
    this.trailPoints = [];
    this._rafId = null;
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
    const width = Math.max(220, Math.round(parent.clientWidth || 420));
    const height = Math.max(260, Math.round(parent.clientHeight || 420));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (this.canvas.width === targetW && this.canvas.height === targetH && this._lastDpr === dpr) {
      return;
    }

    this._lastDpr = dpr;
    this.canvas.width = targetW;
    this.canvas.height = targetH;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    this.layout = computeSpiralLayout({
      width,
      height,
      minOctave: this.minOctave,
      maxOctave: this.maxOctave,
      turnsPerOctave: this.state?.tuning?.turnsPerOctave ?? 1,
    });

    this.render();
  }

  getLayout() {
    return this.layout;
  }

  forceResize() {
    this._handleResize();
  }

  setState(state, division) {
    this.state = state;
    this.division = division;
    this.layout = computeSpiralLayout({
      width: this.layout.width,
      height: this.layout.height,
      minOctave: this.minOctave,
      maxOctave: this.maxOctave,
      turnsPerOctave: state?.tuning?.turnsPerOctave ?? 1,
    });
    if (!state?.input?.showSpiralTrail) {
      this.trailPoints = [];
    }
    this.render();
  }

  setTargetNodes(centsList) {
    this.targetCentsList = Array.isArray(centsList) ? centsList.slice() : [];
    this.render();
  }

  setRevealedNodes(centsList) {
    this.revealedCentsList = Array.isArray(centsList) ? centsList.slice() : [];
    this.render();
  }

  setAnchorNode(absCents) {
    this.anchorCents = Number.isFinite(absCents) ? absCents : null;
    this.render();
  }

  setActiveVoice(voiceId, visual) {
    this.activeVoices.set(voiceId, visual);

    if (this.state?.input?.showSpiralTrail !== false) {
      const now = performance.now();
      const pt = centsToSpiralPoint(visual.outputCents, this.layout);
      this.trailPoints.push({
        voiceId,
        x: pt.x,
        y: pt.y,
        rawCents: visual.rawCents,
        outputCents: visual.outputCents,
        createdAt: now,
      });
      if (this.trailPoints.length > MAX_TRAIL_POINTS) {
        this.trailPoints.splice(0, this.trailPoints.length - MAX_TRAIL_POINTS);
      }
    }

    this._scheduleFrame();
  }

  removeActiveVoice(voiceId) {
    this.activeVoices.delete(voiceId);
    this._scheduleFrame();
  }

  clearVoices() {
    this.activeVoices.clear();
    this.trailPoints = [];
    this.render();
  }

  _scheduleFrame() {
    if (this._rafId !== null) {
      return;
    }
    const loop = () => {
      this._rafId = null;
      this.render();
      if (this.activeVoices.size > 0 || this.trailPoints.length > 0) {
        this._rafId = requestAnimationFrame(loop);
      }
    };
    this._rafId = requestAnimationFrame(loop);
  }

  _pruneTrails(now) {
    const durationMs = Math.max(0, Number(this.state?.input?.trailDurationMs ?? 1800));
    if (durationMs <= 0 || this.state?.input?.showSpiralTrail === false) {
      this.trailPoints = [];
      return 0;
    }
    this.trailPoints = this.trailPoints.filter((pt) => now - pt.createdAt < durationMs);
    return durationMs;
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const { width, height, cx, cy, minRadius, maxRadius, minOctave, maxOctave, startAngleRad } = this.layout;
    ctx.clearRect(0, 0, width, height);

    // 1. Hintergrund-Radialringe (Orientierung für radiale Modulation)
    const radialSteps = 4;
    for (let i = 0; i <= radialSteps; i += 1) {
      const r = minRadius + ((maxRadius - minRadius) * i) / radialSteps;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = i === radialSteps ? 'rgba(78, 205, 196, 0.22)' : 'rgba(147, 163, 186, 0.1)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 12-Uhr-Referenzlinie (Grundton / C)
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(startAngleRad) * (minRadius - 10), cy + Math.sin(startAngleRad) * (minRadius - 10));
    ctx.lineTo(cx + Math.cos(startAngleRad) * (maxRadius + 10), cy + Math.sin(startAngleRad) * (maxRadius + 10));
    ctx.strokeStyle = 'rgba(78, 205, 196, 0.35)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Archimedische Spiral-Leitlinie
    const minCents = minOctave * CENTS_PER_OCTAVE;
    const maxCents = maxOctave * CENTS_PER_OCTAVE;
    const curveSteps = Math.max(200, Math.round(this.layout.totalTurns * 96));

    ctx.beginPath();
    for (let i = 0; i <= curveSteps; i += 1) {
      const absCents = minCents + ((maxCents - minCents) * i) / curveSteps;
      const pt = centsToSpiralPoint(absCents, this.layout);
      if (i === 0) {
        ctx.moveTo(pt.x, pt.y);
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    ctx.strokeStyle = 'rgba(78, 205, 196, 0.42)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 3. Teilungs-Knoten
    const nodes = buildSpiralNodes(this.division, this.layout);
    const showStepLabels = (this.division?.stepsPerOctave ?? 12) <= 19;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const node of nodes) {
      const r = node.isRoot ? 5.2 : 3.2;
      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      ctx.fillStyle = node.isRoot ? '#4ecdc4' : 'rgba(230, 237, 247, 0.55)';
      ctx.fill();

      if (node.isRoot) {
        const labelOffset = 14;
        const lx = cx + Math.cos(node.angle) * (node.radius + labelOffset);
        const ly = cy + Math.sin(node.angle) * (node.radius + labelOffset);
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#4ecdc4';
        ctx.fillText(`${node.label}${node.octave}`, lx, ly);
      } else if (showStepLabels && node.radius > minRadius + 24) {
        const lx = cx + Math.cos(node.angle) * (node.radius + 11);
        const ly = cy + Math.sin(node.angle) * (node.radius + 11);
        ctx.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(147, 163, 186, 0.78)';
        ctx.fillText(node.label, lx, ly);
      }
    }

    // 3b. Optionale Ziel-/Vorgabe-Knoten (Gehörtraining)
    for (const targetCents of this.targetCentsList) {
      const pt = centsToSpiralPoint(targetCents, this.layout);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 12, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 3c. Gesetzter Anker für Relativ-Klick (Intervalle / Akkorde)
    if (Number.isFinite(this.anchorCents)) {
      const pt = centsToSpiralPoint(this.anchorCents, this.layout);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 14, 0, Math.PI * 2);
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 3d. Aufgelöste Lösungs-Knoten (reveal / Treffer)
    for (const revealedCents of this.revealedCentsList) {
      const pt = centsToSpiralPoint(revealedCents, this.layout);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // 4. Trail-Anzeige
    const now = performance.now();
    const trailDurationMs = this._pruneTrails(now);
    if (trailDurationMs > 0) {
      for (const pt of this.trailPoints) {
        const alpha = Math.max(0, 1 - (now - pt.createdAt) / trailDurationMs);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.5 + alpha * 3, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(78, 205, 196, ${(alpha * 0.45).toFixed(3)})`;
        ctx.fill();
      }
    }

    // 5. Aktive Stimmen (Multitouch + Tastatur)
    const showCentOffset = this.state?.input?.showCentOffsetOnSpiral !== false;
    for (const voice of this.activeVoices.values()) {
      const snappedPt = centsToSpiralPoint(voice.outputCents, this.layout);
      const rawPt = centsToSpiralPoint(voice.rawCents, this.layout);

      if (showCentOffset && voice.snapped && Math.abs(voice.rawCents - voice.outputCents) > 0.5) {
        ctx.beginPath();
        ctx.moveTo(rawPt.x, rawPt.y);
        ctx.lineTo(snappedPt.x, snappedPt.y);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rawPt.x, rawPt.y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.fill();
      }

      // Radial-Modulations-Halo
      const haloRadius = 11 + (voice.radialNorm ?? 0.5) * 14;
      ctx.beginPath();
      ctx.arc(snappedPt.x, snappedPt.y, haloRadius, 0, Math.PI * 2);
      ctx.fillStyle = voice.source === 'keyboard'
        ? 'rgba(129, 140, 248, 0.22)'
        : 'rgba(78, 205, 196, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(snappedPt.x, snappedPt.y, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = voice.source === 'keyboard' ? '#818cf8' : '#4ecdc4';
      ctx.fill();
      ctx.strokeStyle = '#0c1017';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (voice.label) {
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#e6edf7';
        ctx.fillText(voice.label, snappedPt.x, snappedPt.y - haloRadius - 7);
      }
    }

    // Dezenter Zentrumshinweis
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = 'rgba(147, 163, 186, 0.55)';
    ctx.fillText('Radial → Mod', cx, cy);
  }

  destroy() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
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
