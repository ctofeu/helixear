import {
  OVERTONE_DIVISION_ID,
  computeOvertoneBendBounds,
  formatCentsAsNote,
} from '../core/tuning.js';
import {
  buildSpiralNodes,
  centsToSpiralPoint,
  computeSpiralLayout,
} from './spiral-geometry.js';

const MAX_TRAIL_POINTS = 280;

export class SpiralCanvas {
  constructor(canvas, { minCents = 2400, maxCents = 7200 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.minCents = minCents;
    this.maxCents = maxCents;
    this._lastDpr = 1;

    this.state = null;
    this.division = null;
    this.layout = computeSpiralLayout({
      width: 420,
      height: 420,
      minCents: this.minCents,
      maxCents: this.maxCents,
      turnsPerOctave: 1,
    });

    this.activeVoices = new Map();
    this.targetCentsList = [];
    this.revealedCentsList = [];
    this.anchorCents = null;
    this.trailPoints = [];
    this._rafId = null;
    this._resizeObserver = null;

    this._boundViewportResize = () => this._handleResize();
    this._handleResize();
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver(this._boundViewportResize);
      this._resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    } else {
      window.addEventListener('resize', this._boundViewportResize);
    }
    document.addEventListener('fullscreenchange', this._boundViewportResize);
    window.addEventListener('orientationchange', this._boundViewportResize);
    window.visualViewport?.addEventListener('resize', this._boundViewportResize);
  }

  _buildLayout(width, height) {
    return computeSpiralLayout({
      width,
      height,
      minCents: this.state?.tuning?.minCents ?? this.minCents,
      maxCents: this.state?.tuning?.maxCents ?? this.maxCents,
      turnsPerOctave: this.state?.tuning?.turnsPerOctave ?? 1,
    });
  }

  _handleResize() {
    const parent = this.canvas.parentElement ?? this.canvas;
    const width = Math.max(120, Math.round(this.canvas.clientWidth || parent.clientWidth || 420));
    const height = Math.max(120, Math.round(this.canvas.clientHeight || parent.clientHeight || 420));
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

    this.layout = this._buildLayout(width, height);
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
    this.minCents = state?.tuning?.minCents ?? this.minCents;
    this.maxCents = state?.tuning?.maxCents ?? this.maxCents;
    this.layout = this._buildLayout(this.layout.width, this.layout.height);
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

  _drawArcAlongSpiral(ctx, startCents, endCents, strokeStyle, lineWidth = 7) {
    if (endCents - startCents < 1) {
      return;
    }
    ctx.beginPath();
    const segments = 8;
    for (let s = 0; s <= segments; s += 1) {
      const c = startCents + ((endCents - startCents) * s) / segments;
      const pt = centsToSpiralPoint(c, this.layout);
      if (s === 0) {
        ctx.moveTo(pt.x, pt.y);
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  _drawSnapArcs(ctx, nodes, isOvertoneMode) {
    const snapEnabled = Boolean(this.state?.input?.snapEnabled);
    if (!snapEnabled || nodes.length === 0) {
      return;
    }

    const { minCents, maxCents } = this.layout;
    ctx.save();
    ctx.lineCap = 'round';

    if (isOvertoneMode) {
      const bendRatioUp = this.state?.input?.overtoneBendRatioUp ?? 0.45;
      const bendRatioDown = this.state?.input?.overtoneBendRatioDown ?? 0.35;
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        const intensity = node.intensity ?? 1;
        const bounds = computeOvertoneBendBounds(i, nodes, { bendRatioUp, bendRatioDown });
        const width = Math.max(2.5, 2.5 + intensity * 4.2);

        if (bounds.maxBendDown > 1) {
          this._drawArcAlongSpiral(
            ctx,
            Math.max(minCents, node.absCents - bounds.maxBendDown),
            node.absCents,
            `rgba(129, 140, 248, ${(0.12 + intensity * 0.16).toFixed(3)})`,
            width,
          );
        }
        if (bounds.maxBendUp > 1) {
          this._drawArcAlongSpiral(
            ctx,
            node.absCents,
            Math.min(maxCents, node.absCents + bounds.maxBendUp),
            `rgba(78, 205, 196, ${(0.12 + intensity * 0.18).toFixed(3)})`,
            width,
          );
        }
      }
      ctx.restore();
      return;
    }

    const snapRadiusCents = Math.max(0, Number(this.state?.input?.snapRadiusCents) || 0);
    if (snapRadiusCents <= 0) {
      ctx.restore();
      return;
    }

    const allowOverlap = Boolean(this.state?.input?.looseSnap);
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const prevGap = (!allowOverlap && i > 0) ? (node.absCents - nodes[i - 1].absCents) * 0.48 : snapRadiusCents;
      const nextGap = (!allowOverlap && i < nodes.length - 1) ? (nodes[i + 1].absCents - node.absCents) * 0.48 : snapRadiusCents;
      const leftSpan = Math.min(snapRadiusCents, prevGap);
      const rightSpan = Math.min(snapRadiusCents, nextGap);
      const startCents = Math.max(minCents, node.absCents - leftSpan);
      const endCents = Math.min(maxCents, node.absCents + rightSpan);
      const alpha = 0.14 + (node.intensity ?? 1) * 0.12;
      this._drawArcAlongSpiral(ctx, startCents, endCents, `rgba(78, 205, 196, ${alpha.toFixed(3)})`, 7);
    }
    ctx.restore();
  }

  _drawLaneBoundaries(ctx) {
    // Dezente Mittellinien zwischen zwei benachbarten Spiral-Windungen (Grenzen für Radial-Ziel)
    const { minCents, maxCents, turnSpacing, turnsPerOctave } = this.layout;
    if (this.layout.totalTurns < 1.0 || turnSpacing < 22) {
      return;
    }
    const halfOctaveCents = 600 / turnsPerOctave;
    const startCents = minCents + halfOctaveCents;
    const endCents = maxCents - halfOctaveCents;
    if (endCents <= startCents) {
      return;
    }

    const steps = Math.max(120, Math.round(this.layout.totalTurns * 64));
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const c = startCents + ((endCents - startCents) * i) / steps;
      const pt = centsToSpiralPoint(c, this.layout);
      if (i === 0) {
        ctx.moveTo(pt.x, pt.y);
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    ctx.strokeStyle = 'rgba(147, 163, 186, 0.14)';
    ctx.setLineDash([3, 6]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  render() {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }

    const { width, height, cx, cy, minRadius, maxRadius, minCents, maxCents, startAngleRad } = this.layout;
    ctx.clearRect(0, 0, width, height);

    const isOvertoneMode = this.state?.tuning?.divisionId === OVERTONE_DIVISION_ID;
    const overtoneConfig = isOvertoneMode
      ? {
        enabled: true,
        rootCents: this.state?.tuning?.overtoneRootCents ?? minCents,
        minPartial: this.state?.tuning?.overtoneMinPartial ?? 1,
        maxPartial: this.state?.tuning?.overtoneMaxPartial ?? 16,
      }
      : null;

    // 1. Windungs-Grenzen (Mittellinien zwischen benachbarten Helix-Linien = Radial-Ziel 0 % / 100 %)
    this._drawLaneBoundaries(ctx);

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
    const curveSteps = Math.max(200, Math.round(this.layout.totalTurns * 96));
    if (isOvertoneMode) {
      for (let i = 0; i < curveSteps; i += 1) {
        const t = i / curveSteps;
        const c0 = minCents + (maxCents - minCents) * t;
        const c1 = minCents + (maxCents - minCents) * ((i + 1) / curveSteps);
        const p0 = centsToSpiralPoint(c0, this.layout);
        const p1 = centsToSpiralPoint(c1, this.layout);
        const lineWidth = Math.max(0.7, 2.2 - t * 1.45);
        const alpha = Math.max(0.14, 0.44 - t * 0.28);
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.lineTo(p1.x, p1.y);
        ctx.strokeStyle = `rgba(78, 205, 196, ${alpha.toFixed(3)})`;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    } else {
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
    }

    // 3. Teilungs- oder Naturton-Knoten + visueller Snap-/Bend-Bereich
    const nodes = buildSpiralNodes(this.division, this.layout, overtoneConfig);
    this._drawSnapArcs(ctx, nodes, isOvertoneMode);

    const showStepLabels = isOvertoneMode || (this.division?.stepsPerOctave ?? 12) <= 19;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let lastLabelPt = null;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      const intensity = node.intensity ?? 1;
      const r = isOvertoneMode
        ? (node.isRoot ? 6.4 : Math.max(1.9, 1.5 + intensity * 4.2))
        : (node.isRoot ? 5.2 : 3.2);

      ctx.beginPath();
      ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
      if (node.isRoot) {
        ctx.fillStyle = '#4ecdc4';
      } else if (isOvertoneMode) {
        const alpha = Math.max(0.24, Math.min(0.95, 0.16 + intensity * 0.8));
        ctx.fillStyle = `rgba(125, 211, 252, ${alpha.toFixed(3)})`;
      } else {
        ctx.fillStyle = 'rgba(230, 237, 247, 0.55)';
      }
      ctx.fill();

      const distToPrevLabel = lastLabelPt
        ? Math.hypot(node.x - lastLabelPt.x, node.y - lastLabelPt.y)
        : Number.POSITIVE_INFINITY;

      if (node.isRoot || (isOvertoneMode && i === 0)) {
        const labelOffset = 15;
        const lx = cx + Math.cos(node.angle) * (node.radius + labelOffset);
        const ly = cy + Math.sin(node.angle) * (node.radius + labelOffset);
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = '#4ecdc4';
        const rootText = isOvertoneMode
          ? `${node.partial}·${formatCentsAsNote(node.absCents)}`
          : `${node.label}${node.octave}`;
        ctx.fillText(rootText, lx, ly);
        lastLabelPt = node;
      } else if (showStepLabels && distToPrevLabel >= 15 && (isOvertoneMode || node.radius > minRadius + 20)) {
        const lx = cx + Math.cos(node.angle) * (node.radius + 11);
        const ly = cy + Math.sin(node.angle) * (node.radius + 11);
        ctx.font = isOvertoneMode
          ? `500 ${intensity > 0.55 ? 10 : 9}px ui-monospace, SFMono-Regular, Menlo, monospace`
          : '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = isOvertoneMode
          ? `rgba(230, 237, 247, ${Math.max(0.28, intensity * 0.92).toFixed(3)})`
          : 'rgba(147, 163, 186, 0.78)';
        ctx.fillText(node.label, lx, ly);
        lastLabelPt = node;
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
      } else if (showCentOffset && !voice.snapped && Number.isFinite(voice.anchorCents) && Math.abs(voice.outputCents - voice.anchorCents) > 0.5) {
        // Bend-Verbindungslinie vom eingerasteten Ausgangston (Legeres Snap / Oberton-Bend)
        const anchorPt = centsToSpiralPoint(voice.anchorCents, this.layout);
        ctx.beginPath();
        ctx.moveTo(anchorPt.x, anchorPt.y);
        ctx.lineTo(snappedPt.x, snappedPt.y);
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(anchorPt.x, anchorPt.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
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
    ctx.fillText(isOvertoneMode ? 'Naturtöne' : 'Radial → Mod', cx, cy);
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
    if (this._boundViewportResize) {
      window.removeEventListener('resize', this._boundViewportResize);
      window.removeEventListener('orientationchange', this._boundViewportResize);
      window.visualViewport?.removeEventListener('resize', this._boundViewportResize);
      document.removeEventListener('fullscreenchange', this._boundViewportResize);
      this._boundViewportResize = null;
    }
  }
}
