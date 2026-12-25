import {
  applySnap,
  findNearestNode,
  findNearestOvertoneNode,
  resolveLooseSnap,
  resolveOvertoneBend,
} from '../core/tuning.js';
import { computeDraggedCents, computeLaneRadialNorm, pointToSpiralHit } from '../ui/spiral-geometry.js';
import { DoubleTapDetector } from './double-tap.js';

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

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
    const overtoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;

    let snapResult;
    let overtoneAnchorIndex = null;
    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      snapResult = resolveOvertoneBend({
        rawCents: hit.rawCents,
        anchorIndex: null,
        overtoneNodes,
        bendRatioUp: input.overtoneBendRatioUp,
        bendRatioDown: input.overtoneBendRatioDown,
        snapEnabled: input.snapEnabled,
      });
      overtoneAnchorIndex = snapResult.anchorIndex;
    } else {
      snapResult = applySnap(hit.rawCents, this.getDivision(), {
        enabled: input.snapEnabled,
        radiusCents: input.snapRadiusCents,
      });
    }

    const voiceId = `ptr-${event.pointerId}-0`;
    this.activePointers.set(event.pointerId, {
      voiceSeq: 0,
      voiceId,
      dualVoiceId: `ptr-${event.pointerId}-dual`,
      dualCents: null,
      prevRawAngle: hit.rawAngle,
      prevRawCents: hit.rawCents,
      anchorFingerCents: hit.rawCents,
      anchorCents: snapResult.outputCents,
      initialSnapped: snapResult.snapped,
      initialNearest: snapResult.nearest,
      overtoneAnchorIndex,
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
      anchorCents: snapResult.snapped ? snapResult.outputCents : null,
      snapped: snapResult.snapped,
      nearest: snapResult.nearest,
      radialNorm: computeLaneRadialNorm(hit.dist, snapResult.outputCents, layout),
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

    const input = this.getInputConfig();
    const overtoneNodes = this.getOvertoneNodes ? this.getOvertoneNodes() : null;
    let snapResult;
    let anchorCents = null;

    if (Array.isArray(overtoneNodes) && overtoneNodes.length > 0) {
      snapResult = resolveOvertoneBend({
        rawCents: draggedRawCents,
        anchorIndex: entry.overtoneAnchorIndex,
        overtoneNodes,
        bendRatioUp: input.overtoneBendRatioUp,
        bendRatioDown: input.overtoneBendRatioDown,
        snapEnabled: input.snapEnabled,
      });
      entry.overtoneAnchorIndex = snapResult.anchorIndex;
      anchorCents = snapResult.anchorCents ?? null;
    } else if (input.snapEnabled && input.looseSnap && entry.initialSnapped) {
      // Legeres Snap: bis zum Fangradius des nächsten Tons benden und dort einschnappen
      const deltaCents = draggedRawCents - entry.anchorFingerCents;
      const bentCents = clamp(entry.anchorCents + deltaCents, layout.minCents, layout.maxCents);
      snapResult = resolveLooseSnap({
        bentCents,
        anchorCents: entry.anchorCents,
        division: this.getDivision(),
        snapRadiusCents: input.snapRadiusCents,
      });
      anchorCents = snapResult.anchorCents;
    } else {
      snapResult = applySnap(draggedRawCents, this.getDivision(), {
        enabled: input.snapEnabled,
        radiusCents: input.snapRadiusCents,
      });
      anchorCents = snapResult.snapped ? snapResult.outputCents : null;
    }

    const radialNorm = computeLaneRadialNorm(hit.dist, draggedRawCents, layout);

    if (snapResult.snappedToNewAnchor) {
      this.onVoiceEnd?.({
        voiceId: entry.voiceId,
        pointerId: event.pointerId,
        source: 'pointer',
      });
      entry.voiceSeq += 1;
      entry.voiceId = `ptr-${event.pointerId}-${entry.voiceSeq}`;
      entry.anchorCents = snapResult.anchorCents;
      entry.anchorFingerCents = draggedRawCents;
      entry.initialNearest = snapResult.nearest;

      this.onVoiceStart?.({
        voiceId: entry.voiceId,
        pointerId: event.pointerId,
        rawCents: draggedRawCents,
        outputCents: snapResult.outputCents,
        anchorCents: snapResult.anchorCents,
        snapped: snapResult.snapped,
        nearest: snapResult.nearest,
        radialNorm,
        x,
        y,
        source: 'pointer',
      });
    } else {
      this.onVoiceMove?.({
        voiceId: entry.voiceId,
        pointerId: event.pointerId,
        rawCents: draggedRawCents,
        outputCents: snapResult.outputCents,
        anchorCents,
        snapped: snapResult.snapped,
        nearest: snapResult.nearest,
        radialNorm,
        x,
        y,
        source: 'pointer',
      });
    }

    const dualCents = Number.isFinite(snapResult.dualCents) ? snapResult.dualCents : null;
    if (dualCents !== null) {
      const dualNearest = Array.isArray(overtoneNodes) && overtoneNodes.length > 0
        ? findNearestOvertoneNode(dualCents, overtoneNodes)
        : findNearestNode(dualCents, this.getDivision());
      const dualPayload = {
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        rawCents: draggedRawCents,
        outputCents: dualCents,
        anchorCents: dualCents,
        snapped: true,
        nearest: dualNearest,
        radialNorm,
        x,
        y,
        isDual: true,
        source: 'pointer',
      };
      if (entry.dualCents === null) {
        this.onVoiceStart?.(dualPayload);
      } else {
        this.onVoiceMove?.(dualPayload);
      }
      entry.dualCents = dualCents;
    } else if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        isDual: true,
        source: 'pointer',
      });
      entry.dualCents = null;
    }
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
    if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        isDual: true,
        source: 'pointer',
      });
    }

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
    if (entry.dualCents !== null) {
      this.onVoiceEnd?.({
        voiceId: entry.dualVoiceId,
        pointerId: event.pointerId,
        isDual: true,
        source: 'pointer',
      });
    }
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
