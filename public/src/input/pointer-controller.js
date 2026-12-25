import { applySnap } from '../core/tuning.js';
import { computeDraggedCents, pointToSpiralHit } from '../ui/spiral-geometry.js';

export class PointerController {
  constructor(canvas, {
    getLayout,
    getDivision,
    getInputConfig,
    onVoiceStart,
    onVoiceMove,
    onVoiceEnd,
  }) {
    this.canvas = canvas;
    this.getLayout = getLayout;
    this.getDivision = getDivision;
    this.getInputConfig = getInputConfig;
    this.onVoiceStart = onVoiceStart;
    this.onVoiceMove = onVoiceMove;
    this.onVoiceEnd = onVoiceEnd;

    this.activePointers = new Map();

    this._onPointerDown = (event) => this.handlePointerDown(event);
    this._onPointerMove = (event) => this.handlePointerMove(event);
    this._onPointerUp = (event) => this.handlePointerEnd(event);

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('lostpointercapture', this._onPointerUp);
  }

  _localCoords(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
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
    const input = this.getInputConfig();
    const division = this.getDivision();
    const snapResult = applySnap(hit.rawCents, division, {
      enabled: input.snapEnabled,
      radiusCents: input.snapRadiusCents,
    });

    const voiceId = `ptr-${event.pointerId}`;
    this.activePointers.set(event.pointerId, {
      voiceId,
      prevRawAngle: hit.rawAngle,
      prevRawCents: hit.rawCents,
    });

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

    const input = this.getInputConfig();
    const division = this.getDivision();
    const snapResult = applySnap(draggedRawCents, division, {
      enabled: input.snapEnabled,
      radiusCents: input.snapRadiusCents,
    });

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
    this.activePointers.delete(event.pointerId);
    this.onVoiceEnd?.({
      voiceId: entry.voiceId,
      pointerId: event.pointerId,
      source: 'pointer',
    });
  }

  clearAll() {
    this.activePointers.clear();
  }

  destroy() {
    this.clearAll();
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('lostpointercapture', this._onPointerUp);
  }
}
