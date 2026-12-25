import { applyOvertoneSnap, applySnap } from '../core/tuning.js';
import { computeDraggedCents, pointToSpiralHit } from '../ui/spiral-geometry.js';
import { DoubleTapDetector } from './double-tap.js';

export class PointerController {
  constructor(canvas, {
    getLayout,
    getDivision,
    getOvertoneNodes = null,
    getInputConfig,
    onVoiceStart,
    onVoiceMove,
    onVoiceEnd,
    onDoubleTap,
  }) {
    this.canvas = canvas;
    this.getLayout = getLayout;
    this.getDivision = getDivision;
    this.getOvertoneNodes = getOvertoneNodes;
    this.getInputConfig = getInputConfig;
    this.onVoiceStart = onVoiceStart;
    this.onVoiceMove = onVoiceMove;
    this.onVoiceEnd = onVoiceEnd;
    this.onDoubleTap = onDoubleTap;

    this.activePointers = new Map();
    this.doubleTap = new DoubleTapDetector();

    this._onPointerDown = (event) => this.handlePointerDown(event);
    this._onPointerMove = (event) => this.handlePointerMove(event);
    this._onPointerUp = (event) => this.handlePointerEnd(event);
    this._onPointerCancel = (event) => this.handlePointerCancel(event);

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerCancel);
    this.canvas.addEventListener('lostpointercapture', this._onPointerCancel);
  }

  _localCoords(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  _snap(rawCents) {
    const input = this.getInputConfig();
    const overtoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      return applyOvertoneSnap(rawCents, overtoneNodes, {
        enabled: input.snapEnabled,
        radiusCents: input.snapRadiusCents,
      });
    }
    return applySnap(rawCents, this.getDivision(), {
      enabled: input.snapEnabled,
      radiusCents: input.snapRadiusCents,
    });
  }

  handlePointerDown(event) {
    event.preventDefault();
    try {
      this.canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Capture in manchen Browsern/Synthetik-Events nicht verfügbar
    }

    const { x, y } = this._localCoords(event);
    const layout = this.getLayout();
    const hit = pointToSpiralHit(x, y, layout);
    const snapResult = this._snap(hit.rawCents);

    const voiceId = `ptr-${event.pointerId}`;
    this.activePointers.set(event.pointerId, {
      voiceId,
      prevRawAngle: hit.rawAngle,
      prevRawCents: hit.rawCents,
    });

    if (this.onDoubleTap) {
      this.doubleTap.onPointerDown({
        pointerId: event.pointerId,
        x,
        y,
        timeMs: performance.now(),
        activeCount: this.activePointers.size,
      });
    }

    this.onVoiceStart?.({
      voiceId,
      pointerId: event.pointerId,
      rawCents: hit.rawCents,
      outputCents: snapResult.outputCents,
      snapped: snapResult.snapped,
      nearest: snapResult.nearest,
      radialNorm: hit.radialNorm,
      x,
      y,
      source: 'pointer',
    });
  }

  handlePointerMove(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    event.preventDefault();

    const { x, y } = this._localCoords(event);
    if (this.onDoubleTap) {
      this.doubleTap.onPointerMove({ pointerId: event.pointerId, x, y });
    }

    const layout = this.getLayout();
    const hit = pointToSpiralHit(x, y, layout);
    const draggedRawCents = computeDraggedCents({
      prevRawAngle: entry.prevRawAngle,
      nextRawAngle: hit.rawAngle,
      prevRawCents: entry.prevRawCents,
      layout,
    });

    entry.prevRawAngle = hit.rawAngle;
    entry.prevRawCents = draggedRawCents;

    const snapResult = this._snap(draggedRawCents);

    this.onVoiceMove?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      rawCents: draggedRawCents,
      outputCents: snapResult.outputCents,
      snapped: snapResult.snapped,
      nearest: snapResult.nearest,
      radialNorm: hit.radialNorm,
      x,
      y,
      source: 'pointer',
    });
  }

  handlePointerEnd(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    const { x, y } = this._localCoords(event);
    this.activePointers.delete(event.pointerId);
    this.onVoiceEnd?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      source: 'pointer',
    });

    if (this.onDoubleTap && this.doubleTap.onPointerUp({
      pointerId: event.pointerId,
      x,
      y,
      timeMs: performance.now(),
    })) {
      this.onDoubleTap({ x, y });
    }
  }

  handlePointerCancel(event) {
    const entry = this.activePointers.get(event.pointerId);
    if (!entry) {
      return;
    }
    this.activePointers.delete(event.pointerId);
    this.doubleTap.onPointerCancel(event.pointerId);
    this.onVoiceEnd?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      source: 'pointer',
    });
  }

  clearAll() {
    this.activePointers.clear();
    this.doubleTap.reset();
  }

  destroy() {
    this.clearAll();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerCancel);
    this.canvas.removeEventListener('lostpointercapture', this._onPointerCancel);
  }
}
